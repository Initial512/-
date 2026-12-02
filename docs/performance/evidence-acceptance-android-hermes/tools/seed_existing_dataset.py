#!/usr/bin/env python3
"""Mark the probe database as "existing data, nothing to recover".

The probe app created meals that are all still `queued` because the preview build has no
vision gateway. For the `cold-existing` start-up scene we rewrite those jobs to a completed
recognition with one food item per meal, so the home list has ordinary finished records and
the recovery query has no work. The script only touches the pulled sqlite copy; the caller is
responsible for pushing it back while the app is force-stopped.
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import time

RECOGNITION = {
    "food_items": [{
        "display_name": "米饭",
        "visual_evidence": "白色米饭，占据碗内大部分",
        "estimated_portion_g": 150,
        "portion_lower_g": 120,
        "portion_upper_g": 180,
        "preparation": "蒸",
        "possible_hidden_ingredients": [],
        "needs_user_confirmation": False,
        "portion": {
            "group": "staple", "region": "center", "scope": "meal", "kind": "staple",
            "size": "medium", "count": [1, 1], "unit_g": [120, 180],
            "basis": "按标准饭碗视觉估算",
        },
        "kcal": 174, "protein_g": 3.9, "fat_g": 0.45, "carbs_g": 38.6,
    }],
    "shared_plate_or_portion_ambiguous": False,
    "unreliable_image": False,
    "uncertainty_notes": [],
}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True)
    parser.add_argument("--now", type=int, default=int(time.time() * 1000))
    args = parser.parse_args()

    con = sqlite3.connect(args.db)
    con.execute("PRAGMA foreign_keys=ON")
    cur = con.cursor()
    jobs = cur.execute("SELECT id, meal_id, photo_id FROM ai_jobs ORDER BY created_at").fetchall()
    payload = json.dumps(RECOGNITION, ensure_ascii=False, sort_keys=True)
    for index, (job_id, meal_id, photo_id) in enumerate(jobs):
        updated = args.now + index
        cur.execute(
            "UPDATE ai_jobs SET state='completed', attempts=1, next_attempt_at=NULL, locked_at=NULL,"
            " last_error_class=NULL, last_error_message=NULL, last_http_status=200,"
            " model='deepseek-v4', finish_reason='stop', latency_ms=900, result_json=?, updated_at=?"
            " WHERE id=?",
            (payload, updated, job_id),
        )
        cur.execute("UPDATE meals SET status='completed', revision=1, updated_at=? WHERE id=?", (updated, meal_id))
        existing = cur.execute("SELECT id FROM food_items WHERE meal_id=?", (meal_id,)).fetchone()
        if existing:
            continue
        cur.execute(
            "INSERT INTO food_items (id, meal_id, meal_revision, display_name, status, kcal_est,"
            " kcal_low, kcal_high, protein_g, fat_g, carbs_g, source_kind, source_ref,"
            " source_version, uncertainty_notes, updated_at, source_photo_id, source_job_id,"
            " candidate_index, intake_ratio)"
            " VALUES (?,?,1,'米饭','active',174,139,209,3.9,0.45,38.6,'database','acceptance_seed',"
            " '1','验收种子数据',?,?,?,0,1)",
            (f"seed-food-{meal_id}", meal_id, updated, photo_id, job_id),
        )
    con.commit()
    state = cur.execute("SELECT state, COUNT(*) FROM ai_jobs GROUP BY state").fetchall()
    meals = cur.execute("SELECT status, COUNT(*) FROM meals GROUP BY status").fetchall()
    foods = cur.execute("SELECT COUNT(*) FROM food_items").fetchone()[0]
    print(json.dumps({"jobs": state, "meals": meals, "food_items": foods, "now": args.now}, ensure_ascii=False))
    con.close()


if __name__ == "__main__":
    main()
