#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 data/ml/a1_model.json 打成前端可直接加载的 js/model-data.js。"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "ml", "a1_model.json")
DST = os.path.join(ROOT, "js", "model-data.js")
FALLBACK = os.path.join(ROOT, "data", "ml", "model.json")


def slim(head):
    if not head:
        return None
    return {
        "tag": head["tag"],
        "label": head["label"],
        "threshold": head["threshold"],
        "features": head["features"],
        "genres": head["genres"],
        "baseline_genre": head["baseline_genre"],
        "scaler": head["scaler"],
        "coef": head["coef"],
        "intercept": head["intercept"],
        "platt": head.get("platt"),
        "metrics_val": head.get("metrics_val"),
        "metrics_test": head.get("metrics_test"),
        "by_year": head.get("by_year"),
        "histgb_test": head.get("histgb_test"),
    }


def main():
    with open(SRC, encoding="utf-8") as f:
        payload = json.load(f)
    out = {
        "version": payload["version"],
        "trained_at": payload["trained_at"],
        "sample": payload["sample"],
        "split": payload["split"],
        "numeric_features": (payload["heads"]["hot"] or {}).get("features", []),
        "genres": (payload["heads"]["hot"] or {}).get("genres", []),
        "baseline_genre": (payload["heads"]["hot"] or {}).get("baseline_genre"),
        "magnitude_bins": payload.get("magnitude_bins", []),
        "label_notes": payload.get("label_notes", {}),
        "feature_notes": payload.get("feature_notes", {}),
        "heads": {k: slim(v) for k, v in payload["heads"].items()},
    }
    body = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    text = "/* 自动生成，勿手改；源：data/ml/a1_model.json */\nwindow.MODEL_DATA = " + body + ";\n"
    with open(DST, "w", encoding="utf-8") as f:
        f.write(text)
    print("wrote", DST, len(text), "bytes")


if __name__ == "__main__":
    main()
