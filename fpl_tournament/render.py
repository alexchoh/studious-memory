#!/usr/bin/env python3
"""Injects data.json into template.html to produce the final dashboard.html
that GitHub Actions publishes to GitHub Pages."""
import html
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.join(HERE, "data.json")
EXTRAS_PATH = os.path.join(HERE, "extras.json")
TEMPLATE_PATH = os.path.join(HERE, "template.html")
OUT_PATH = os.path.join(HERE, "dashboard.html")


def main():
    with open(DATA_PATH) as f:
        data = json.load(f)

    # extras.json (news, deadlines, player form) is optional: the page shows
    # empty states for those sections if fetch_extras.py failed.
    try:
        with open(EXTRAS_PATH) as f:
            extras = json.load(f)
    except (OSError, ValueError):
        extras = {}

    # Manager profile photos: managers/<entry_id>.jpg, published beside the page.
    photo_dir = os.path.join(HERE, "managers")
    extras["manager_photos"] = sorted(
        int(f[:-4]) for f in os.listdir(photo_dir) if f.endswith(".jpg") and f[:-4].isdigit()
    ) if os.path.isdir(photo_dir) else []

    # Prevent a premature </script> close if any name or headline contained it.
    def safe(obj):
        return json.dumps(obj).replace("</", "<\\/")

    safe_json = safe(data)

    with open(TEMPLATE_PATH) as f:
        tpl = f.read()

    title = html.escape(data["league_name"])
    out = tpl.replace("__FPL_EXTRAS_JSON__", safe(extras)).replace("__FPL_DATA_JSON__", safe_json).replace("__PAGE_TITLE__", title)

    with open(OUT_PATH, "w") as f:
        f.write(out)
    print(f"Wrote {OUT_PATH}")


if __name__ == "__main__":
    main()
