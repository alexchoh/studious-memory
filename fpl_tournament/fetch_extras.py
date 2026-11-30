#!/usr/bin/env python3
"""Collects the non-league content shown around the leaderboard: deadlines,
upcoming fixtures, in-form players (with photo codes), injury flags among the
players our managers own, transfer trends and FPL news headlines.

Writes extras.json next to data.json. Every section is best-effort: a failed
source leaves that section empty instead of failing the build.
"""
import html
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import requests

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.join(HERE, "extras.json")
DATA_PATH = os.path.join(HERE, "data.json")
API = "https://fantasy.premierleague.com/api"
UA = {"User-Agent": "Mozilla/5.0 (compatible; fpl-league-dashboard)"}

# FPL-focused feeds first, then general Premier League news as a fallback.
NEWS_FEEDS = [
    ("Fantasy Football Scout", "https://www.fantasyfootballscout.co.uk/feed/"),
    ("Fantasy Football Hub", "https://www.fantasyfootballhub.co.uk/feed"),
    ("Fantasy Football Fix", "https://www.fantasyfootballfix.com/blog/feed/"),
    ("BBC Sport", "https://feeds.bbci.co.uk/sport/football/premier-league/rss.xml"),
]
POSITIONS = {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}


def get_json(path):
    r = requests.get(f"{API}/{path}", headers=UA, timeout=30)
    r.raise_for_status()
    return r.json()


def strip_tags(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def fetch_news(limit_per_feed=6, total=12):
    items = []
    for source, url in NEWS_FEEDS:
        try:
            r = requests.get(url, headers=UA, timeout=20)
            r.raise_for_status()
            root = ET.fromstring(r.content)
        except Exception as e:  # noqa: BLE001 - any feed failure is non-fatal
            print(f"news: {source} failed: {e}", file=sys.stderr)
            continue
        media = "{http://search.yahoo.com/mrss/}"
        for it in root.iter("item"):
            title = strip_tags(it.findtext("title"))
            link = (it.findtext("link") or "").strip()
            if not title or not link.startswith("http"):
                continue
            try:
                published = parsedate_to_datetime(it.findtext("pubDate")).astimezone(timezone.utc).isoformat()
            except Exception:  # noqa: BLE001
                published = None
            image = None
            for tag in (f"{media}thumbnail", f"{media}content", "enclosure"):
                el = it.find(tag)
                if el is not None and el.get("url", "").startswith("https://"):
                    image = el.get("url")
                    break
            summary = strip_tags(it.findtext("description"))
            items.append({
                "source": source, "title": title, "link": link,
                "published": published, "image": image,
                "summary": summary[:220],
            })
            if sum(1 for i in items if i["source"] == source) >= limit_per_feed:
                break
        if len(items) >= total:
            break
    items.sort(key=lambda i: i["published"] or "", reverse=True)
    return items[:total]


def player_card(e, teams):
    t = teams[e["team"]]
    return {
        "id": e["id"], "name": e["web_name"], "code": e["code"],
        "team": t["short_name"], "team_code": t["code"],
        "pos": POSITIONS.get(e["element_type"], ""),
        "price": e["now_cost"] / 10, "form": float(e["form"]),
        "total_points": e["total_points"],
        "selected_by": float(e["selected_by_percent"]),
        "transfers_in_event": e["transfers_in_event"],
        "transfers_out_event": e["transfers_out_event"],
        "chance": e["chance_of_playing_next_round"],
        "news": e["news"],
    }


def owned_player_ids(league):
    """Element ids in our managers' latest squads, with who owns them."""
    owners = {}
    gw = league.get("current_event")
    for row in league.get("leaderboard", []):
        try:
            picks = get_json(f"entry/{row['entry_id']}/event/{gw}/picks/")["picks"]
        except Exception as e:  # noqa: BLE001
            print(f"picks for {row['entry_id']} failed: {e}", file=sys.stderr)
            continue
        for p in picks:
            owners.setdefault(p["element"], []).append(row["team_name"])
    return owners


def main():
    out = {"generated_at": datetime.now(timezone.utc).isoformat()}
    boot = get_json("bootstrap-static/")
    teams = {t["id"]: t for t in boot["teams"]}
    elements = boot["elements"]

    upcoming = [e for e in boot["events"] if not e["finished"]]
    out["deadlines"] = [
        {"gw": e["id"], "deadline": e["deadline_time"], "is_current": e["is_current"], "is_next": e["is_next"]}
        for e in upcoming[:4]
    ]
    nxt = next((e for e in boot["events"] if e["is_next"]), None)
    out["next_gw"] = nxt["id"] if nxt else None

    if nxt:
        try:
            fx = get_json(f"fixtures/?event={nxt['id']}")
            out["fixtures"] = [{
                "kickoff": f["kickoff_time"],
                "home": teams[f["team_h"]]["short_name"], "home_code": teams[f["team_h"]]["code"],
                "away": teams[f["team_a"]]["short_name"], "away_code": teams[f["team_a"]]["code"],
                "home_fdr": f["team_h_difficulty"], "away_fdr": f["team_a_difficulty"],
            } for f in sorted(fx, key=lambda f: f["kickoff_time"] or "")]
        except Exception as e:  # noqa: BLE001
            print(f"fixtures failed: {e}", file=sys.stderr)
            out["fixtures"] = []

    active = [e for e in elements if e["status"] != "u" and e["minutes"] > 0]
    out["form_players"] = [player_card(e, teams) for e in sorted(active, key=lambda e: -float(e["form"]))[:8]]
    out["top_scorers"] = [player_card(e, teams) for e in sorted(active, key=lambda e: -e["total_points"])[:5]]
    out["transfers_in"] = [player_card(e, teams) for e in sorted(elements, key=lambda e: -e["transfers_in_event"])[:5]]
    out["transfers_out"] = [player_card(e, teams) for e in sorted(elements, key=lambda e: -e["transfers_out_event"])[:5]]
    budget = [e for e in active if e["now_cost"] <= 55]
    out["budget_picks"] = [player_card(e, teams) for e in sorted(budget, key=lambda e: -float(e["form"]))[:4]]

    by_name = {e["web_name"]: e for e in elements}
    out["players_by_name"] = {n: {"code": e["code"], "team": teams[e["team"]]["short_name"]} for n, e in by_name.items()}

    try:
        with open(DATA_PATH) as f:
            league = json.load(f)
        owners = owned_player_ids(league)
        by_id = {e["id"]: e for e in elements}
        flagged = []
        for pid, who in owners.items():
            e = by_id.get(pid)
            if e and e["news"] and (e["chance_of_playing_next_round"] or 0) < 100:
                card = player_card(e, teams)
                card["owned_by"] = sorted(set(who))
                flagged.append(card)
        out["league_flags"] = sorted(flagged, key=lambda c: (c["chance"] or 0, -len(c["owned_by"])))
    except Exception as e:  # noqa: BLE001
        print(f"league flags failed: {e}", file=sys.stderr)
        out["league_flags"] = []

    out["news"] = fetch_news()

    with open(OUT_PATH, "w") as f:
        json.dump(out, f)
    print(f"Wrote {OUT_PATH}: {len(out['news'])} news items, {len(out['league_flags'])} flags")


if __name__ == "__main__":
    main()
