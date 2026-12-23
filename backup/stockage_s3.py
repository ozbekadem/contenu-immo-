#!/usr/bin/env python3
"""MyPinMap — protection du stockage des sauvegardes (Backblaze B2 ou tout stockage compatible S3).

Le compartiment est créé avec le verrouillage des objets en mode CONFORMITÉ (30 jours) : pendant ce délai,
aucune version d'un fichier ne peut être effacée, ni par erreur, ni par quelqu'un qui aurait volé une clé,
ni même avec la clé maîtresse du compte. Une « suppression » ne fait que masquer le fichier.

Commandes :
  etat                         contrôle le verrou du compartiment et compte fichiers, versions et masquages
  prolonger [--jours 30]       reporte le verrou de tous les fichiers actuels (appelé tous les 10 jours par la tâche de nuit)
  revenir-au 2026-12-24T03:00:00Z [--confirmer]
                               remet le stockage dans son état à cette date, après une suppression ou une altération
                               (accidentelle ou malveillante) : les fichiers masqués depuis réapparaissent, les fichiers
                               remplacés depuis retrouvent leur contenu d'origine (copié en nouvelle version), rien n'est
                               effacé. Sans --confirmer : simple aperçu. Nécessite la clé du propriétaire.

Configuration (variables d'environnement) : RESTIC_REPOSITORY (s3:https://hôte/compartiment/dossier),
AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_DEFAULT_REGION (facultatif).
"""
import argparse
import datetime as dt
import json
import os
import sys
from urllib.parse import urlparse

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

MIN_DAYS = 30


def target():
    repo = os.environ.get("RESTIC_REPOSITORY", "")
    if not repo.startswith("s3:"):
        sys.exit("RESTIC_REPOSITORY doit être de la forme s3:https://hôte/compartiment/dossier")
    u = urlparse(repo[3:])
    parts = u.path.lstrip("/").split("/", 1)
    bucket, prefix = parts[0], (parts[1].rstrip("/") + "/" if len(parts) > 1 and parts[1] else "")
    region = os.environ.get("AWS_DEFAULT_REGION") or (u.hostname.split(".")[1] if u.hostname.startswith("s3.") else "us-east-1")
    s3 = boto3.client("s3", endpoint_url=f"{u.scheme}://{u.netloc}", region_name=region,
                      config=Config(retries={"max_attempts": 5, "mode": "standard"}, s3={"addressing_style": "path"}))
    return s3, bucket, prefix


def lock_config(s3, bucket):
    try:
        c = s3.get_object_lock_configuration(Bucket=bucket)["ObjectLockConfiguration"]
    except ClientError as e:
        return None, str(e)
    r = c.get("Rule", {}).get("DefaultRetention", {})
    days = r.get("Days") or (r.get("Years", 0) * 365)
    return {"active": c.get("ObjectLockEnabled") == "Enabled", "mode": r.get("Mode"), "days": days}, None


def cmd_etat(a):
    s3, bucket, prefix = target()
    lock, err = lock_config(s3, bucket)
    current = versions = markers = 0
    for page in s3.get_paginator("list_object_versions").paginate(Bucket=bucket, Prefix=prefix):
        for v in page.get("Versions", []):
            versions += 1
            current += 1 if v["IsLatest"] else 0
        markers += sum(1 for m in page.get("DeleteMarkers", []) if m["IsLatest"])
    ok = bool(lock and lock["active"] and lock["mode"] == "COMPLIANCE" and lock["days"] >= MIN_DAYS)
    out = {"verrou": lock, "verrou_conforme": ok, "fichiers": current, "versions": versions, "masques": markers}
    if err:
        out["erreur"] = err
    print(json.dumps(out, ensure_ascii=False))
    if not ok:
        print(f"ALERTE : le compartiment n'est pas verrouillé en mode conformité {MIN_DAYS} jours.", file=sys.stderr)
        sys.exit(1)


def cmd_prolonger(a):
    s3, bucket, prefix = target()
    until = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=a.jours)
    n = 0
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
        for o in page.get("Contents", []):
            s3.put_object_retention(Bucket=bucket, Key=o["Key"],
                                    Retention={"Mode": "COMPLIANCE", "RetainUntilDate": until})
            n += 1
    print(json.dumps({"prolonges": n, "jusqu_au": until.isoformat()}))


def cmd_revenir(a):
    s3, bucket, prefix = target()
    at = dt.datetime.fromisoformat(a.au.replace("Z", "+00:00"))
    hist = {}  # clé -> [(date, type, version)]
    for page in s3.get_paginator("list_object_versions").paginate(Bucket=bucket, Prefix=prefix):
        for v in page.get("Versions", []):
            hist.setdefault(v["Key"], []).append((v["LastModified"], "fichier", v["VersionId"], v["IsLatest"]))
        for m in page.get("DeleteMarkers", []):
            hist.setdefault(m["Key"], []).append((m["LastModified"], "masque", m["VersionId"], m["IsLatest"]))
    unhide, restore = [], []
    for key, h in hist.items():
        h.sort(key=lambda x: x[0])
        latest = [x for x in h if x[3]][0]
        before = [x for x in h if x[0] <= at]
        if latest[0] <= at or not before:
            continue  # inchangé depuis la date, ou créé après (ex. nouvelle sauvegarde légitime)
        target_v = before[-1]
        if target_v[1] == "masque":
            continue  # déjà supprimé à cette date
        if latest[1] == "masque" and all(x[1] == "masque" for x in h if x[0] > at):
            unhide.append((key, [x[2] for x in h if x[0] > at]))
        else:
            restore.append((key, target_v[2]))
    if a.confirmer:
        for key, markers in unhide:
            for vid in markers:
                s3.delete_object(Bucket=bucket, Key=key, VersionId=vid)
        for key, vid in restore:
            s3.copy_object(Bucket=bucket, Key=key, CopySource={"Bucket": bucket, "Key": key, "VersionId": vid})
    print(json.dumps({"au": at.isoformat(), "fichiers_reapparus": len(unhide), "fichiers_retablis": len(restore),
                      "apercu": not a.confirmer,
                      "ensuite": "restic unlock, puis restic check --read-data, puis node backup/mpm-sauvegarde.mjs verifier"},
                     ensure_ascii=False))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = p.add_subparsers(dest="cmd", required=True)
    sp.add_parser("etat").set_defaults(f=cmd_etat)
    x = sp.add_parser("prolonger")
    x.add_argument("--jours", type=int, default=MIN_DAYS)
    x.set_defaults(f=cmd_prolonger)
    x = sp.add_parser("revenir-au")
    x.add_argument("au")
    x.add_argument("--confirmer", action="store_true")
    x.set_defaults(f=cmd_revenir)
    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
