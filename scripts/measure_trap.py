"""Measure the DVF repeated-valeur_fonciere trap. Usage: python -I measure_trap.py <csv> [<csv>...]
Naive  = treat each CSV line as one sale.
Correct = one price per id_mutation (value is identical on all its lines).
Apartment sale = mutation whose Vente lines contain exactly one local of type 'Appartement'
and no 'Maison' (so price/apartment is meaningful); also reports the loose variant."""
import csv, sys, os
from collections import defaultdict

def load(path):
    rows = []
    with open(path, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["nature_mutation"] != "Vente" or not r["valeur_fonciere"]:
                continue
            rows.append(r)
    return rows

def measure(path):
    rows = load(path)
    # naive: every line with type_local == Appartement
    naive_apt = [float(r["valeur_fonciere"]) for r in rows if r["type_local"] == "Appartement"]
    naive_sum = sum(float(r["valeur_fonciere"]) for r in rows)
    muts = defaultdict(list)
    for r in rows:
        muts[r["id_mutation"]].append(r)
    # check: value consistent within a mutation?
    incons = sum(1 for m in muts.values() if len({r["valeur_fonciere"] for r in m}) > 1)
    multi = sum(1 for m in muts.values() if len(m) > 1)
    corr_sum = sum(float(m[0]["valeur_fonciere"]) for m in muts.values())
    # mutation-level apartments: mutations with exactly 1 apartment line and no other main local (house)
    one_apt = []
    for m in muts.values():
        types = [r["type_local"] for r in m]
        if types.count("Appartement") == 1 and "Maison" not in types:
            one_apt.append(float(m[0]["valeur_fonciere"]))
    any_apt = [float(m[0]["valeur_fonciere"]) for m in muts.values()
               if any(r["type_local"] == "Appartement" for r in m)]
    mean = lambda x: sum(x) / len(x) if x else float("nan")
    print(f"== {os.path.basename(path)}")
    print(f"  Vente lines {len(rows)} | mutations {len(muts)} | multi-line mutations {multi} | mutations with differing value across lines {incons}")
    print(f"  SUM  naive (all lines) {naive_sum:,.0f} | mutation-level {corr_sum:,.0f} | overcount x{naive_sum/corr_sum:.2f} (+{(naive_sum/corr_sum-1)*100:.0f}%)")
    print(f"  MEAN apartment price  naive per line (n={len(naive_apt)}) {mean(naive_apt):,.0f}")
    print(f"       per mutation with >=1 apartment (n={len(any_apt)}) {mean(any_apt):,.0f}")
    print(f"       per mutation with exactly 1 apartment, no house (n={len(one_apt)}) {mean(one_apt):,.0f}")
    print(f"       naive vs single-apartment mutations: {(mean(naive_apt)/mean(one_apt)-1)*100:+.0f}%")

for p in sys.argv[1:]:
    measure(p)
