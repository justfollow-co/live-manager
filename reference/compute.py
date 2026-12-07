#!/usr/bin/env python3
"""
Implémentation de RÉFÉRENCE des règles de calcul (docs/03-regles-de-calcul.md).

Ce script n'est pas le produit : il sert d'oracle. Il lit les jeux de test de fixtures/,
applique les règles, et écrit fixtures/expected/*.json. Le moteur TypeScript (packages/core)
doit reproduire ces fichiers à l'identique (docs/03 §11).

Usage :  python3 reference/compute.py            (régénère fixtures/expected/)
Dépendance : openpyxl.
"""
import csv, json, hashlib, os, sys
from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime, timedelta
from collections import defaultdict, Counter
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FX = os.path.join(ROOT, "fixtures")

# ----------------------------------------------------------------------------------------------
# Paramètres du moteur (valeurs par défaut du produit)
# ----------------------------------------------------------------------------------------------
SESSION_GAP_MIN = 45        # deux commandes LIVE séparées de plus de 45 min = deux sessions
SESSION_MIN_ORDERS = 5      # en dessous, ce n'est pas une session (commandes « LIVE isolées »)
LIVE_DAY_CUTOFF_H = 5       # une session qui démarre avant 5h du matin appartient à la veille
# Faute d'historique de règlements, AUCUN taux par défaut (docs/03 §6.3, §12.8) : pas d'estimation.
DEFAULT_SETTLE_RATIO = None
MARGIN_WINDOW_DAYS = 30     # prix de revente et marge : 30 derniers jours de vente de l'article…
MARGIN_MIN_PIECES = 10      # …ou depuis le début s'il y a moins de 10 pièces dans la fenêtre (§12.4)


# ----------------------------------------------------------------------------------------------
# 1. Lecture des exports
# ----------------------------------------------------------------------------------------------
def clean(v):
    return ("" if v is None else str(v)).replace("\t", "").replace("\xa0", " ").strip()

def money(v):
    """'5,99 EUR' | '0 EUR' | '23,89 €' | '-4.99' | '/' | '' -> float"""
    s = clean(v).replace("EUR", "").replace("€", "").replace(" ", "").replace(",", ".")
    if s in ("", "/"):
        return 0.0
    try:
        return float(s)
    except ValueError:
        return 0.0

def parse_order_dt(v):
    """Export commandes : 'MM/DD/YYYY h:mm:ss AM|PM' (format US même en interface française)."""
    s = clean(v)
    if not s:
        return None
    return datetime.strptime(s, "%m/%d/%Y %I:%M:%S %p")

def read_orders_csv(path):
    """Renvoie (lignes normalisées, méta du fichier). Une ligne = un SKU d'une commande."""
    with open(path, encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        header = [clean(c) for c in next(reader)]
        raw = [dict(zip(header, r)) for r in reader]
    # Variante d'en-tête vue le 10/11/2026 : 'State, Country, County, Districts, Villages'
    # au lieu de 'Country, Region, Department, District, City' (State = pays, Country = région).
    alt_geo = "Region" not in header and "State" in header
    lines = []
    for r in raw:
        country = clean(r["State"]) if alt_geo else clean(r["Country"])
        region = clean(r["Country"]) if alt_geo else clean(r.get("Region", ""))
        cancelled_at = parse_order_dt(r.get("Cancelled Time"))
        is_cancelled = clean(r.get("Cancelation/Return Type")) == "Cancel" or cancelled_at is not None
        paid_at = parse_order_dt(r.get("Paid Time"))
        lines.append({
            "order_id": clean(r["Order ID"]),
            "sku_id": clean(r["SKU ID"]),
            "seller_sku": clean(r["Seller SKU"]),
            "product_name": clean(r["Product Name"]),
            "variation": clean(r["Variation"]),
            "qty": int(clean(r["Quantity"]) or 0),
            "unit_price": money(r["SKU Unit Original Price"]),
            "subtotal_before": money(r["SKU Subtotal Before Discount"]),
            "platform_discount": money(r["SKU Platform Discount"]),
            "seller_discount": money(r["SKU Seller Discount"]),
            "line_paid": money(r["SKU Subtotal After Discount"]),
            # champs de niveau commande, répétés sur chaque ligne de la commande
            "shipping_paid": money(r["Shipping Fee After Discount"]),
            "shipping_platform_discount": money(r["Shipping Fee Platform Discount"]),
            "order_amount": money(r["Order Amount"]),
            "created_at": parse_order_dt(r["Created Time"]),
            "paid_at": paid_at,
            "cancelled_at": cancelled_at,
            "is_cancelled": is_cancelled,
            "never_paid": is_cancelled and paid_at is None,
            "cancel_by": clean(r.get("Cancel By")),
            "cancel_reason": clean(r.get("Cancel Reason")),
            "status_raw": clean(r["Order Status"]),
            "channel": clean(r.get("Order Channel")) or "unknown",
            "buyer": (hashlib.sha256(("fixture-salt:" + clean(r["Buyer Username"])).encode()).hexdigest()[:16]
                      if clean(r["Buyer Username"]) else None),
            "country": country, "region": region,
            "payment_method": clean(r.get("Payment Method")),
            "is_gift": money(r["SKU Subtotal Before Discount"]) == 0,
        })
    statuses = Counter(l["status_raw"] for l in lines)
    meta = {
        "rows": len(lines),
        "orders": len({l["order_id"] for l in lines}),
        "from": min(l["created_at"] for l in lines), "to": max(l["created_at"] for l in lines),
        # Export partiel = un seul statut présent (ex. filtre « À expédier ») : il ne contient
        # ni les annulations ni les commandes déjà expédiées.
        "partial": len(statuses) == 1,
        "has_cancellations": any(l["is_cancelled"] for l in lines),
    }
    return lines, meta

def merge_order_exports(files):
    """Fusionne des exports dans l'ordre fourni : la dernière version d'une ligne (order_id, sku_id) gagne.
    Une commande absente d'un export plus récent est conservée telle quelle."""
    merged, metas = {}, []
    for path in files:
        lines, meta = read_orders_csv(path)
        metas.append({**meta, "file": os.path.basename(path)})
        for l in lines:
            merged[(l["order_id"], l["sku_id"])] = l
    return list(merged.values()), metas

INCOME_NUM = ["Total settlement amount", "Net sales", "Subtotal before discounts", "Seller discounts",
              "Refund subtotal before seller discounts", "Shipping", "TikTok Shop shipping fee", "Customer shipping fee",
              "TikTok Shop shipping incentive", "Actual return shipping fee", "Return shipping fee reimbursement",
              "Fees", "TikTok Shop commission fee", "EPR Pay on Behalf service fee", "Smart Promotion fee",
              "GMV Max ad fee", "Adjustment amount", "Customer payment", "Customer refund", "Platform discounts",
              "Platform discounts refund"]

def read_income_xlsx(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    def sheet(name):
        ws = wb[name]
        it = ws.iter_rows(values_only=True)
        header = [clean(c) for c in next(it)]
        return [dict(zip(header, r)) for r in it if any(v is not None for v in r)]
    details = []
    for r in sheet("Order details"):
        d = {"statement_id": clean(r["Statement ID"]), "statement_date": clean(r["Statement date"]),
             "payment_id": clean(r["Payment ID"]), "type": clean(r["Type"]),
             "order_id": clean(r["Order/adjustment ID"]), "sku_id": clean(r["SKU ID"]),
             "qty": int(money(r["Quantity"])), "adjustment_reason": clean(r.get("Adjustment reason"))}
        for c in INCOME_NUM:
            d[c] = money(r.get(c))
        details.append(d)
    statements = [{"statement_id": clean(r["Statement ID"]), "payment_id": clean(r["Payment ID"]),
                   "date": clean(r["Statement date"]), "status": clean(r["Status"]),
                   "total": money(r["Total settlement amount"])} for r in sheet("Statements")]
    payments = [{"payment_id": clean(r["Payment ID"]), "date": clean(r["Payment initiation date"]),
                 "status": clean(r["Status"]), "amount": money(r["Payment amount"])} for r in sheet("Payments")]
    return details, statements, payments

def merge_income_exports(files):
    det, st, pay = {}, {}, {}
    for path in files:
        d, s, p = read_income_xlsx(path)
        for x in d:   # clé de dédoublonnage d'une ligne de relevé
            det[(x["statement_id"], x["type"], x["order_id"], x["sku_id"], x["adjustment_reason"])] = x
        for x in s:
            st[x["statement_id"]] = x
        for x in p:
            pay[x["payment_id"]] = x
    return list(det.values()), list(st.values()), list(pay.values())


# ----------------------------------------------------------------------------------------------
# 2. Commandes, sessions de live
# ----------------------------------------------------------------------------------------------
def build_orders(lines):
    by = defaultdict(list)
    for l in lines:
        by[l["order_id"]].append(l)
    orders = {}
    for oid, ls in by.items():
        f = ls[0]
        orders[oid] = {
            "order_id": oid, "created_at": min(l["created_at"] for l in ls),
            "is_cancelled": any(l["is_cancelled"] for l in ls), "never_paid": any(l["never_paid"] for l in ls),
            "channel": f["channel"], "buyer": f["buyer"], "region": f["region"], "country": f["country"],
            "payment_method": f["payment_method"], "order_amount": f["order_amount"],
            "shipping_paid": max(l["shipping_paid"] for l in ls),
            "shipping_platform_discount": max(l["shipping_platform_discount"] for l in ls),
            "products_paid": round(sum(l["line_paid"] for l in ls), 2),
            "platform_discount": round(sum(l["platform_discount"] for l in ls), 2),
            "pieces": sum(l["qty"] for l in ls if not l["is_gift"]),
            "gifts": sum(l["qty"] for l in ls if l["is_gift"]),
            "lines": ls,
        }
    return orders

def detect_sessions(orders):
    """Sessions = grappes de commandes du canal LIVE (annulées comprises : elles prouvent que le live tournait)."""
    live = sorted((o for o in orders.values() if o["channel"] == "LIVE"), key=lambda o: o["created_at"])
    clusters, cur = [], []
    for o in live:
        if cur and (o["created_at"] - cur[-1]["created_at"]) > timedelta(minutes=SESSION_GAP_MIN):
            clusters.append(cur); cur = []
        cur.append(o)
    if cur:
        clusters.append(cur)
    sessions = []
    for c in clusters:
        if len(c) < SESSION_MIN_ORDERS:
            continue
        start, end = c[0]["created_at"], c[-1]["created_at"]
        sessions.append({"start": start, "end": end,
                         "live_day": (start - timedelta(hours=LIVE_DAY_CUTOFF_H)).date().isoformat()})
    return sessions

def assign_sessions(orders, sessions):
    """Toute commande (quel que soit le canal) passée entre le début et la fin d'une session lui est rattachée."""
    for o in orders.values():
        o["session_index"] = None
        for i, s in enumerate(sessions):
            if s["start"] <= o["created_at"] <= s["end"]:
                o["session_index"] = i
                break


# ----------------------------------------------------------------------------------------------
# 3. Indicateurs
# ----------------------------------------------------------------------------------------------
def r2(x):
    return round(x + 1e-9, 2)

# Arrondi au centime (docs/03, « Arrondis ») : demi supérieur, appliqué une seule fois, là où la règle le dit.
def cents(x):
    """Montant en euros (float issu de sommes de valeurs à deux décimales) -> centimes entiers."""
    return int((Decimal(repr(x)) * 100).quantize(Decimal(1), ROUND_HALF_UP))

def round_cent(x):
    """Valeur exacte (Decimal) arrondie au centime, demi supérieur -> euros (float à deux décimales)."""
    return float(Decimal(x).quantize(Decimal("0.01"), ROUND_HALF_UP))

def kpis(order_list, duration_h=None, first_seen=None):
    paid = [o for o in order_list if not o["is_cancelled"]]
    cancelled = [o for o in order_list if o["is_cancelled"]]
    ca = sum(o["products_paid"] for o in paid)
    pieces = sum(o["pieces"] for o in paid)
    prod = defaultdict(lambda: [0, 0.0])
    for o in paid:
        for l in o["lines"]:
            if not l["is_gift"]:
                prod[l["product_name"]][0] += l["qty"]; prod[l["product_name"]][1] += l["line_paid"]
    top = max(prod.items(), key=lambda kv: kv[1][1]) if prod else None
    out = {
        "orders_paid": len(paid), "orders_cancelled": len(cancelled),
        "orders_never_paid": sum(1 for o in cancelled if o["never_paid"]),
        "cancel_rate": r2(len(cancelled) / len(order_list)) if order_list else 0,
        # acheteuses sans pseudo : ni nouvelles ni fidèles, comptées à part (« inconnues »)
        "buyers": len({o["buyer"] for o in paid if o["buyer"]}),
        "buyers_unknown": sum(1 for o in paid if not o["buyer"]),
        "pieces": pieces, "gifts": sum(o["gifts"] for o in paid),
        "revenue_products": r2(ca),
        "revenue_total_paid": r2(sum(o["order_amount"] for o in paid)),
        "shipping_paid": r2(sum(o["shipping_paid"] for o in paid)),
        "platform_discounts": r2(sum(o["platform_discount"] for o in paid)),
        "avg_basket": r2(ca / len(paid)) if paid else 0,
        "pieces_per_order": r2(pieces / len(paid)) if paid else 0,
        "orders_multi_piece": sum(1 for o in paid if o["pieces"] >= 2),
        "top_product": top[0] if top else None,
        "top_product_share": r2(top[1][1] / ca) if top and ca else 0,
        "by_channel": dict(Counter(o["channel"] for o in paid)),
        "by_payment_method": dict(Counter(o["payment_method"] for o in paid)),
    }
    if duration_h is not None:
        out["duration_hours"] = r2(duration_h)
        out["revenue_per_hour"] = r2(ca / duration_h) if duration_h > 0 else 0
    if first_seen is not None:
        out["new_buyers"] = len({o["buyer"] for o in paid if o["buyer"] and first_seen[o["buyer"]] == o["order_id"]})
    return out

def live_reports(orders, sessions, metas):
    paid_sorted = sorted((o for o in orders.values() if not o["is_cancelled"]), key=lambda o: o["created_at"])
    first_seen = {}
    for o in paid_sorted:
        if o["buyer"]:
            first_seen.setdefault(o["buyer"], o["order_id"])
    # Annulations connues ? Non si la journée n'est couverte que par des exports partiels.
    full_ranges = [(m["from"], m["to"]) for m in metas if not m["partial"]]
    days = defaultdict(list)
    for i, s in enumerate(sessions):
        days[s["live_day"]].append(i)
    reports = []
    for day, idxs in sorted(days.items()):
        ol = [o for o in orders.values() if o["session_index"] in idxs]
        dur = sum((sessions[i]["end"] - sessions[i]["start"]).total_seconds() / 3600 for i in idxs)
        rep = {"live_day": day, **kpis(ol, dur, first_seen)}
        rep["cancellations_known"] = all(any(a <= sessions[i]["start"] and sessions[i]["end"] <= b for a, b in full_ranges) for i in idxs)
        rep["sessions"] = [{"start": sessions[i]["start"].isoformat(sep=" "), "end": sessions[i]["end"].isoformat(sep=" "),
                            **{k: v for k, v in kpis([o for o in ol if o["session_index"] == i],
                                                     (sessions[i]["end"] - sessions[i]["start"]).total_seconds() / 3600).items()
                               if k in ("orders_paid", "pieces", "revenue_products", "revenue_per_hour", "duration_hours", "avg_basket")}}
                           for i in idxs]
        reports.append(rep)
    off = kpis([o for o in orders.values() if o["session_index"] is None])
    return reports, off

def unit_costs(catalog, settings):
    """Coût unitaire retenu par sku (docs/03 §5, §12.6). Prix d'achat absent => None (« inconnu »), jamais 0.
    Les fixtures ne contiennent que des prix HT (purchase_price_ht).
    Le coût unitaire est arrondi au centime (demi supérieur) juste après la conversion de TVA, puis multiplié
    par la quantité : la somme des coûts par article égale toujours le total (docs/03, « Arrondis »)."""
    vat = 1 + Decimal(repr(settings["vat"]["rate"])) if not settings["vat"]["registered"] else Decimal(1)
    return {c["sku_id"]: (round_cent(Decimal(repr(c["purchase_price_ht"])) * vat)
                          if c.get("purchase_price_ht") is not None else None) for c in catalog}

def settle_ratio(orders, details):
    """Taux de reversement constaté (§6.3) : règlements / (paiement + coupons) sur les commandes réglées,
    connues, non annulées et sans remboursement. None s'il n'y a aucun historique : pas de taux inventé."""
    num, den, per_order = settle_parts(orders, details)
    return (num / den if den else DEFAULT_SETTLE_RATIO), per_order

def settle_parts(orders, details):
    """Numérateur et dénominateur du taux constaté (en euros), et règlements cumulés par commande."""
    per_order = defaultdict(lambda: defaultdict(float))
    for d in details:
        if d["type"] == "Order":
            for c in INCOME_NUM:
                per_order[d["order_id"]][c] += d[c]
    num = den = 0.0
    for oid, v in per_order.items():
        o = orders.get(oid)
        if o and not o["is_cancelled"] and v["Customer refund"] == 0:
            # publicité prélevée (GMV Max) : hors taux, elle reste sur la ligne publicité (docs/03 §6.4)
            num += v["Total settlement amount"] - v["GMV Max ad fee"]; den += v["Customer payment"] + v["Platform discounts"]
    return num, den, per_order

def settled_lines(orders, details):
    """Lignes de relevé `Type = Order` cumulées par ligne de commande (order_id, sku_id), tous relevés
    confondus, pour les commandes connues et non annulées. (Canal implicite : l'oracle ne lit que TikTok ;
    dans le moteur la clé est (canal, commande, fiche).)"""
    out = defaultdict(lambda: defaultdict(float))
    for d in details:
        o = orders.get(d["order_id"])
        if d["type"] == "Order" and o and not o["is_cancelled"]:
            for c in INCOME_NUM:
                out[(d["order_id"], d["sku_id"])][c] += d[c]
    return out

def detect_returns(orders, details):
    """LA détection des retours (§6.4, §8, §9), seule utilisée partout : résultat, stock, taux de retour.
    Une ligne est « revenue » si, cumulée sur tous les relevés, la somme des remboursements annule la somme
    des sous-totaux (écart < 0,005 €) sur une commande non annulée. Un remboursement partiel (geste
    commercial) n'est pas un retour. Quantité = celle de la ligne de commande. Renvoie [(order_id, sku_id, qty)]."""
    out = []
    for (oid, sku), v in settled_lines(orders, details).items():
        refund, subtotal = v["Refund subtotal before seller discounts"], v["Subtotal before discounts"]
        if refund < 0 and abs(refund + subtotal) < 0.005:
            qty = sum(l["qty"] for l in orders[oid]["lines"] if l["sku_id"] == sku)
            out.append((oid, sku, qty))
    return sorted(out)

def returned_pieces(orders, details, settings):
    """Pièces qui reviennent en stock : les retours détectés, si le réglage « les retours reviennent en stock »
    est actif. La même liste sert au stock ET au coût rajouté au résultat."""
    return detect_returns(orders, details) if settings.get("returns_back_to_stock", True) else []

def product_report(orders, details, catalog, settings):
    cost = unit_costs(catalog, settings)
    ratio, _ = settle_ratio(orders, details)
    settled = settled_lines(orders, details)   # relevés cumulés par ligne (order_id, sku_id)
    refunded = defaultdict(float)   # CA remboursé par sku (relevés), commandes non annulées, retours partiels compris
    for (_, sku), v in settled.items():
        refunded[sku] += -v["Refund subtotal before seller discounts"]
    returned = defaultdict(int)     # pièces revenues par sku : même détection que le résultat et le stock
    for _, sku, qty in detect_returns(orders, details):
        returned[sku] += qty
    agg, sold = {}, defaultdict(list)
    for o in orders.values():
        if o["is_cancelled"]:
            continue
        for l in o["lines"]:
            a = agg.setdefault(l["sku_id"], {"sku_id": l["sku_id"], "seller_sku": l["seller_sku"], "product_name": l["product_name"],
                                             "variation": l["variation"], "is_gift": l["is_gift"], "pieces": 0, "revenue_paid": 0.0,
                                             "platform_discounts": 0.0, "orders": 0})
            a["pieces"] += l["qty"]; a["revenue_paid"] += l["line_paid"]; a["platform_discounts"] += l["platform_discount"]; a["orders"] += 1
            sold[l["sku_id"]].append((o, l))
    out = []
    for a in agg.values():
        c = cost.get(a["sku_id"])
        seller_rev = a["revenue_paid"] + a["platform_discounts"]   # le coupon TikTok est reversé au vendeur
        gross = seller_rev - c * a["pieces"] if c is not None else None
        a.update({"revenue_paid": r2(a["revenue_paid"]), "platform_discounts": r2(a["platform_discounts"]),
                  "revenue_seller": r2(seller_rev),
                  "unit_cost": r2(c) if c is not None else None,
                  "cost_total": r2(c * a["pieces"]) if c is not None else None,
                  # « Marge brute » : avant frais de la plateforme (info-bulle, ou seule avec « avant frais »)
                  "gross_margin": r2(gross) if gross is not None else None,
                  "gross_margin_rate": (r2(gross / seller_rev) if seller_rev else 0) if gross is not None else None,
                  "refunded_amount": r2(refunded.get(a["sku_id"], 0)),
                  # taux de retour de l'article : pièces revenues (detect_returns) / pièces vendues
                  "returned_pieces": returned.get(a["sku_id"], 0),
                  "return_rate": r2(returned.get(a["sku_id"], 0) / a["pieces"]) if a["pieces"] else None})
        a.update(margin_after_fees(sold[a["sku_id"]], settled, c, ratio))
        out.append(a)
    return sorted(out, key=lambda a: (-a["revenue_paid"], a["sku_id"]))

def margin_after_fees(sold, settled, c, ratio):
    """« Marge » (§12.4) : après frais de la plateforme, par pièce.
    - Fenêtre : 30 derniers jours de vente, ou depuis le début si moins de 10 pièces dans la fenêtre.
    - Prix de revente (liste des articles) = CA vendeur / pièces (payé pour l'article + coupons de la plateforme)
      sur les commandes payées non annulées : disponible dès l'import des commandes.
    - Base de la marge : les seules lignes réglées SANS remboursement (les retours s'affichent à part, taux de
      retour). Sur ces lignes : prix de la base (`margin_price`, même définition que le prix de revente) et
      recette nette = règlement / pièces, port compris dans les deux sens.
    - Taux de marge = (recette nette − prix d'achat) / prix de la base. Peut dépasser la marge brute.
    - Sans ligne de base : recette estimée = prix de revente × taux constaté, et le taux se rapporte au prix de revente."""
    last = max(o["created_at"] for o, _ in sold)
    window = [(o, l) for o, l in sold if o["created_at"] >= last - timedelta(days=MARGIN_WINDOW_DAYS)]
    if sum(l["qty"] for _, l in window) < MARGIN_MIN_PIECES:
        window = sold
    pieces = sum(l["qty"] for _, l in window)
    resale = sum(l["line_paid"] + l["platform_discount"] for _, l in window) / pieces if pieces else None
    base_lines = [(o, l) for o, l in window
                  if (o["order_id"], l["sku_id"]) in settled and settled[(o["order_id"], l["sku_id"])]["Customer refund"] == 0]
    base = [settled[(o["order_id"], l["sku_id"])] for o, l in base_lines]
    base_pieces = sum(l["qty"] for _, l in base_lines)
    parts, price = None, resale
    if base_pieces:
        price = sum(l["line_paid"] + l["platform_discount"] for _, l in base_lines) / base_pieces
        per = lambda col: sum(v[col] for v in base) / base_pieces
        # publicité prélevée (GMV Max) : hors marge de l'article, comptée sur la ligne publicité (docs/03 §6.4)
        net, estimated = per("Total settlement amount") - per("GMV Max ad fee"), False
        # détail de l'info-bulle : ventes − frais ± port net ± ajustements = recette nette
        parts = {"sales": per("Net sales"), "fees": per("Fees") - per("GMV Max ad fee"), "shipping_net": per("Shipping"),
                 "adjustments": per("Adjustment amount")}
    elif resale is not None and ratio is not None:
        net, estimated = resale * ratio, True            # étiqueté « estimé »
    else:
        net, estimated = None, False                     # ni règlement ni taux : « avant frais »
    margin = net - c if net is not None and c is not None else None   # coût inconnu : « à compléter »
    return {"resale_price": r2(resale) if resale is not None else None,
            "pieces_settled": base_pieces,
            "margin_price": r2(price) if price is not None else None,
            "net_per_piece": r2(net) if net is not None else None,
            "net_per_piece_estimated": estimated,
            "net_sales_per_piece": r2(parts["sales"]) if parts else None,
            "fees_per_piece": r2(parts["fees"]) if parts else None,
            "shipping_net_per_piece": r2(parts["shipping_net"]) if parts else None,
            "adjustments_per_piece": r2(parts["adjustments"]) if parts else None,
            "margin_per_piece": r2(margin) if margin is not None else None,
            "margin_rate": r2(margin / price) if margin is not None and price else None}

def finance_report(orders, details, statements, payments, catalog, settings):
    cost = unit_costs(catalog, settings)
    ratio, per_order = settle_ratio(orders, details)
    settled_ids = set(per_order)
    paid_orders = [o for o in orders.values() if not o["is_cancelled"]]
    pending = [o for o in paid_orders if o["order_id"] not in settled_ids]
    pending_base = sum(o["order_amount"] + o["platform_discount"] + o["shipping_platform_discount"] for o in pending)
    # Frais des commandes non réglées (§12.8) : taux constaté (rang 2), sinon taux saisi par le vendeur (rang 3),
    # sinon rien. Sans source, pas d'estimation du « à recevoir » ni de résultat (affichés « — »).
    manual = settings.get("manual_fees", {}).get("tiktok_shop")
    # Estimation globale : base × taux, calculée exactement puis arrondie UNE fois, sur le total (docs/03, « Arrondis »).
    if ratio is not None:
        num, den, _ = settle_parts(orders, details)
        pending_est = round_cent(Decimal(cents(pending_base)) * cents(num) / cents(den) / 100)
        fee_source = "observed"
    elif manual and manual.get("rate") is not None:
        rate = Decimal(repr(manual["rate"]))
        pending_est = round_cent(sum(Decimal(cents(o["order_amount"])) / 100 - Decimal(cents(o["products_paid"])) / 100 * rate
                                     for o in pending))
        fee_source = "manual_rate"
    else:
        pending_est, fee_source = None, None
    tot = lambda c: sum(d[c] for d in details)
    statements_total = sum(s["total"] for s in statements)
    received = sum(p["amount"] for p in payments if p["status"] == "Paid")
    cogs = gifts = 0.0
    missing = {"pieces": 0, "gift_pieces": 0, "revenue": 0.0}   # pièces vendues sans prix d'achat (comptées 0 €)
    for o in paid_orders:
        for l in o["lines"]:
            c = cost.get(l["sku_id"])
            if c is None:
                missing["gift_pieces" if l["is_gift"] else "pieces"] += l["qty"]; missing["revenue"] += l["line_paid"]
            elif l["is_gift"]:
                gifts += c * l["qty"]
            else:
                cogs += c * l["qty"]
    # Pièces intégralement remboursées sur une commande non annulée : la marchandise revient en stock (réglage)
    returned_cost = sum((cost.get(sku) or 0) * qty for _, sku, qty in returned_pieces(orders, details, settings))
    packaging = settings["packaging_cost_per_order"] * len(paid_orders)
    # Publicité (§6.4) : la saisie l'emporte ; sinon ce qui a été prélevé sur les versements (« d'après tes
    # relevés ») ; sinon rien (« sans la pub »). Le prélèvement est rajouté au règlement : compté une seule fois.
    ads_deducted = -tot("GMV Max ad fee")
    entries = settings.get("ads_gmv_max_entries") or []
    if entries:
        ads, ads_source = max(entries, key=lambda e: e["date"])["cumulative_total"], "entered"
    elif ads_deducted:
        ads, ads_source = ads_deducted, "from_statements"
    else:
        ads, ads_source = 0, "not_entered"
    # Résultat : jamais faux. Commandes non réglées sans aucune source de frais => null + raison.
    unavailable = "no_fee_source" if pending and pending_est is None else None
    # Réglé = somme des lignes de règlement (égale aux relevés), hors commandes annulées : l'état de la
    # commande l'emporte (docs/03 §6.4). Sur TikTok, une commande annulée réglée est aussitôt remboursée (0 €).
    cancelled_settled = sum(d["Total settlement amount"] for d in details
                            if d["type"] == "Order" and orders.get(d["order_id"], {}).get("is_cancelled"))
    tiktok_total = tot("Total settlement amount") - cancelled_settled + (pending_est or 0) if unavailable is None else None
    result = tiktok_total + ads_deducted - cogs + returned_cost - gifts - packaging - ads if unavailable is None else None
    return {
        "orders_paid": len(paid_orders), "orders_settled": len([o for o in paid_orders if o["order_id"] in settled_ids]),
        "orders_pending": len(pending),
        "customers_paid_total": r2(sum(o["order_amount"] for o in paid_orders)),
        "statements_total": r2(statements_total), "payments_received": r2(received),
        "cancelled_orders_settled": r2(cancelled_settled),
        "settled_breakdown": {
            "customer_payment": r2(tot("Customer payment")), "platform_discounts": r2(tot("Platform discounts")),
            "platform_discounts_refund": r2(tot("Platform discounts refund")), "customer_refund": r2(tot("Customer refund")),
            "commission": r2(tot("TikTok Shop commission fee")), "shipping_label": r2(tot("TikTok Shop shipping fee")),
            "shipping_incentive": r2(tot("TikTok Shop shipping incentive")), "epr": r2(tot("EPR Pay on Behalf service fee")),
            "smart_promotion": r2(tot("Smart Promotion fee")),
            "return_shipping_net": r2(tot("Actual return shipping fee") + tot("Return shipping fee reimbursement")),
            "adjustments": r2(tot("Adjustment amount")), "total_settlement": r2(tot("Total settlement amount")),
        },
        # taux de commission constaté : lignes de relevé sans remboursement uniquement
        "observed_commission_rate_pct": commission_rate(details),
        "settle_ratio": round(ratio, 4) if ratio is not None else None, "pending_base": r2(pending_base),
        "pending_estimate": r2(pending_est) if pending_est is not None else None,
        "tiktok_total_expected": r2(tiktok_total) if tiktok_total is not None else None,
        "cogs": r2(cogs), "returned_goods_cost": r2(returned_cost), "gifts_cost": r2(gifts),
        "packaging": r2(packaging), "ads": r2(ads), "ads_source": ads_source,
        "ads_deducted_from_payouts": r2(ads_deducted),
        "net_result": r2(result) if result is not None else None,
        "net_result_per_order": (r2(result / len(paid_orders)) if paid_orders else 0) if result is not None else None,
        "net_result_unavailable_reason": unavailable,
        "pending_fee_source": fee_source if pending else None,
        # Pièces sans prix d'achat : comptées 0 € dans le résultat, qui porte alors « estimé » et « N sans prix »
        "missing_cost_pieces": missing["pieces"], "missing_cost_gift_pieces": missing["gift_pieces"],
        "missing_cost_revenue": r2(missing["revenue"]),
        "net_result_estimated": bool(pending) or missing["pieces"] + missing["gift_pieces"] > 0,
    }

def commission_rate(details):
    ok = [d for d in details if d["type"] == "Order" and d["Customer refund"] == 0 and (d["Customer payment"] + d["Platform discounts"]) > 0]
    base = sum(d["Customer payment"] + d["Platform discounts"] for d in ok)
    return r2(-sum(d["TikTok Shop commission fee"] for d in ok) / base * 100) if base else None

def stock_report(orders, details, catalog, settings):
    """Stock théorique (§8, §12.5). Une commande annulée libère sa pièce ; les cadeaux consomment du stock ;
    les pièces intégralement remboursées reviennent si le réglage est actif (même liste que le résultat)."""
    returned = returned_pieces(orders, details, settings)
    out = []
    for c in catalog:
        if c.get("stock_initial") is None:
            continue
        d0 = datetime.fromisoformat(c["stock_date"])
        sold = sum(l["qty"] for o in orders.values() if not o["is_cancelled"] and o["created_at"] >= d0
                   for l in o["lines"] if l["sku_id"] == c["sku_id"])
        back = sum(qty for oid, sku, qty in returned if sku == c["sku_id"] and orders[oid]["created_at"] >= d0)
        out.append({"sku_id": c["sku_id"], "seller_sku": c["seller_sku"], "stock_initial": c["stock_initial"],
                    "stock_date": c["stock_date"], "sold_since": sold, "returned_since": back,
                    "stock_theoretical": c["stock_initial"] - sold + back})
    return out


# ----------------------------------------------------------------------------------------------
def main():
    settings = json.load(open(os.path.join(FX, "settings.json"), encoding="utf-8"))
    order_files = [os.path.join(FX, f) for f in settings["_fixture_files"]["orders"]]
    income_files = [os.path.join(FX, f) for f in settings["_fixture_files"]["income"]]
    lines, metas = merge_order_exports(order_files)
    details, statements, payments = merge_income_exports(income_files)
    orders = build_orders(lines)
    sessions = detect_sessions(orders)
    assign_sessions(orders, sessions)
    lives, off = live_reports(orders, sessions, metas)
    catalog = settings["catalog"]
    known = {c["sku_id"] for c in catalog}
    out = {
        "imports.json": {
            "order_files": [{**m, "from": m["from"].isoformat(sep=" "), "to": m["to"].isoformat(sep=" ")} for m in metas],
            "order_lines_after_merge": len(lines), "orders_after_merge": len(orders),
            "orders_cancelled": sum(1 for o in orders.values() if o["is_cancelled"]),
            "income_detail_lines_after_merge": len(details), "statements": len(statements), "payments": len(payments),
            "detected_variants": len({l["sku_id"] for l in lines}),
            "variants_missing_in_catalog": sorted({l["sku_id"] for l in lines} - known),
        },
        "lives.json": {"lives": lives, "off_live": off, "all": kpis(list(orders.values()))},
        "products.json": product_report(orders, details, catalog, settings),
        "finance.json": finance_report(orders, details, statements, payments, catalog, settings),
        "stock.json": stock_report(orders, details, catalog, settings),
    }
    os.makedirs(os.path.join(FX, "expected"), exist_ok=True)
    for name, data in out.items():
        with open(os.path.join(FX, "expected", name), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1, default=str)
    f = out["finance.json"]
    print(f"{len(orders)} commandes, {len(sessions)} sessions, {len(lives)} journées de live")
    for l in lives:
        print(f"  {l['live_day']}  {l['orders_paid']:>3} cmd  {l['pieces']:>3} pièces  {l['revenue_products']:>8.2f} €  {l['revenue_per_hour']:>7.2f} €/h  annul. connues: {l['cancellations_known']}")
    print(f"relevés {f['statements_total']} € · en attente {f['orders_pending']} cmd ≈ {f['pending_estimate']} € · résultat {f['net_result']} €")

# ----------------------------------------------------------------------------------------------
# Whatnot : réponses enregistrées de l'API (fixtures/whatnot/api/, docs/02c)
# ----------------------------------------------------------------------------------------------
WN = os.path.join(FX, "whatnot", "api")

def wn_cents(v):
    """Montant en texte ('34', '0.64', '-21.88', '1932.20') -> centimes entiers, sans flottant."""
    return int((Decimal(clean(v) or "0") * 100).to_integral_value(ROUND_HALF_UP))

def wn_load(name):
    with open(os.path.join(WN, name), encoding="utf-8") as f:
        return json.load(f)

def whatnot_report():
    """Indicateurs de référence de l'échantillon Whatnot, recalculés directement sur les réponses et le CSV
    (docs/02c §4, docs/03 §6) : commandes, lives fournis, règlements, à recevoir, montant attendu."""
    manifest = wn_load("manifest.json")
    orders, items, shows, analytics = {}, defaultdict(dict), {}, {}
    for r in manifest["requests"]:
        if not (200 <= r["status"] < 300):
            continue
        body, path = wn_load(r["file"]), r["path"]
        if r["method"] == "GET" and path == "/orders":
            for o in body["data"]:
                orders[o["id"]] = o
        elif path.startswith("/orders/") and path.endswith("/items"):
            for it in body["data"]:
                items[it["order_id"]][it["id"]] = it
        elif r["method"] == "GET" and path == "/shows":
            for sh in body["data"]:
                shows[sh["id"]] = sh
        elif path.startswith("/analytics/shows/"):
            analytics[body["show_id"]] = body
    with open(os.path.join(WN, "reports", "financial.csv"), encoding="utf-8", newline="") as f:
        report = list(csv.DictReader(f))

    known = {oid: o for oid, o in orders.items() if items.get(oid) and o["created_at"]}
    cancelled = {oid for oid, o in known.items() if o["status"] in ("cancelled", "failed")}
    paid = [o for oid, o in known.items() if oid not in cancelled]
    def products(o):
        a = o["amounts"]
        return wn_cents(a["subtotal"]["amount"]) - (wn_cents(a["applied_discount"]["amount"]) if a["applied_discount"] else 0)

    # Règlements : une ligne par transaction ; frais positifs à soustraire (docs/02c §3).
    fam = Counter()
    per_order = defaultdict(lambda: {"total": 0, "payment": 0, "refund": 0})
    total_settled = cancelled_settled = 0
    for r in report:
        t = wn_cents(r["transaction_amount"]); total_settled += t
        typ = r["transaction_type"]
        if typ == "ORDER_EARNINGS":
            price = wn_cents(r["post_coupon_price"]); commission = wn_cents(r["commission_fee"])
            processing = wn_cents(r["processing_fee"]); taxes = wn_cents(r["commission_tax"]) + wn_cents(r["processing_fee_tax"])
            shipping = wn_cents(r["seller_shipping_charge"])
            named = {"payment": price, "commission": -commission, "payment_fees": -processing,
                     "fee_taxes": -taxes, "shipping": -shipping}
        elif typ in ("ORDER_REFUND", "APPEALED_ORDER_REFUND", "ORDER_REFUND_SHIPPING_COSTS", "APPEALED_ORDER_REFUND_SHIPPING_COSTS"):
            named = {"refunds": t}
        elif typ in ("SHIPPING_CHARGE", "CARRIER_ADJUSTMENT", "CARRIER_ADJUSTMENT_REFUND"):
            named = {"shipping": t}
        else:
            named = {}
        for k, v in named.items():
            fam[k] += v
        fam["other"] += t - sum(named.values())
        oid = r["order_id"]
        if oid:
            per_order[oid]["total"] += t
            per_order[oid]["payment"] += named.get("payment", 0)
            per_order[oid]["refund"] += named.get("refunds", 0)
            if oid in cancelled:
                cancelled_settled += t

    # Taux de reversement constaté (§6.3) puis estimation des commandes payées pas encore réglées.
    num = sum(v["total"] for oid, v in per_order.items() if oid in known and oid not in cancelled and v["refund"] == 0)
    den = sum(v["payment"] for oid, v in per_order.items() if oid in known and oid not in cancelled and v["refund"] == 0)
    pending = [o for o in paid if o["id"] not in per_order]
    pending_base = sum(wn_cents(o["amounts"]["total"]["amount"]) for o in pending)
    pending_est = int((Decimal(pending_base) * num / den).to_integral_value(ROUND_HALF_UP)) if den else None
    expected = total_settled - cancelled_settled + pending_est if pending_est is not None else None

    # Lives fournis : début réel des chiffres, sinon première commande ; acheteuses comptées par Whatnot.
    sessions = []
    for sid, sh in sorted(shows.items()):
        own = [o for o in known.values() if o["show_id"] == sid]
        an = analytics.get(sid)
        if an is None and not own:
            continue
        start = an["start_time"] if an else min(o["created_at"] for o in own)
        stats = an if an and an["calculation_status"] == "GENERATED" and an["buyers_count"] is not None else None
        own_paid = [o for o in own if o["id"] not in cancelled]
        sessions.append({
            "show_id": sid, "starts_at": start, "ends_at": sh["ended_at"],
            "orders_paid": len(own_paid), "orders_cancelled": len(own) - len(own_paid),
            "gifts": sum(1 for o in own_paid if o["transaction_type"] == "giveaway"),
            "revenue_products": r2(sum(products(o) for o in own_paid) / 100),
            "buyers": stats["buyers_count"] if stats else 0,
            "new_buyers": stats["first_time_buyers_count"] if stats else None,
            "buyers_unknown": 0 if stats else len(own_paid),
            "platform_estimate": r2(wn_cents(stats["estimated_earnings"]["amount"]) / 100) if stats else None,
        })
    return {
        "orders": len(known), "orders_paid": len(paid), "orders_cancelled": len(cancelled),
        "orders_never_paid": sum(1 for o in known.values() if o["status"] == "failed"),
        "gift_orders": sum(1 for o in paid if o["transaction_type"] == "giveaway"),
        "revenue_products": r2(sum(products(o) for o in paid) / 100),
        "customers_paid_total": r2(sum(wn_cents(o["amounts"]["total"]["amount"]) for o in paid) / 100),
        "settlement_lines": len(report),
        "settled_total": r2(total_settled / 100),
        "cancelled_orders_settled": r2(cancelled_settled / 100),
        "families": {k: r2(v / 100) for k, v in sorted(fam.items())},
        "orders_settled": len(paid) - len(pending), "orders_pending": len(pending),
        "settle_ratio": round(num / den, 4) if den else None,
        "pending_base": r2(pending_base / 100),
        "pending_estimate": r2(pending_est / 100) if pending_est is not None else None,
        "expected_total": r2(expected / 100) if expected is not None else None,
        "sessions": sessions,
    }

def edge_cases():
    """Petits fichiers de cas limites : en-tête géographique alternatif, lignes cadeau."""
    out = {}
    for name in sorted(os.listdir(os.path.join(FX, "edge"))):
        if not name.endswith(".csv"):
            continue
        lines, meta = read_orders_csv(os.path.join(FX, "edge", name))
        orders = build_orders(lines)
        out[name] = {"rows": meta["rows"], "orders": meta["orders"], "partial": meta["partial"],
                     "countries": dict(Counter(o["country"] for o in orders.values())),
                     "regions": dict(Counter(o["region"] for o in orders.values())),
                     "gift_lines": sum(1 for l in lines if l["is_gift"]),
                     "kpis": kpis(list(orders.values()))}
    with open(os.path.join(FX, "expected", "edge_cases.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

if __name__ == "__main__":
    edge_cases()
    with open(os.path.join(FX, "expected", "whatnot.json"), "w", encoding="utf-8") as f:
        json.dump(whatnot_report(), f, ensure_ascii=False, indent=1)
    sys.exit(main())
