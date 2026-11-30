// Shared data loading and section renderers for the style previews.
// Each preview page supplies its own skeleton (elements with data-slot="...")
// and CSS; this file fills the slots with escaped content from data.json and
// extras.json, which the deploy workflow publishes at the site root.
window.FPL = (() => {
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rm = (n) => "RM" + Number(n || 0).toLocaleString("en-MY", { maximumFractionDigits: 0 });
  const pts = (n) => (Number.isInteger(n) ? String(n) : Number(n).toFixed(1));
  const ord = (n) => n + (["th", "st", "nd", "rd"][((n % 100) - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
  const initials = (s) => String(s || "").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  // Premier League image hosts changed paths in 2025; try the new one first,
  // then the long-standing one, then fall back to initials.
  const photoUrls = (code) => [
    `https://resources.premierleague.com/premierleague25/photos/players/110x140/${code}.png`,
    `https://resources.premierleague.com/premierleague/photos/players/110x140/p${code}.png`,
  ];
  const badgeUrls = (code) => [
    `https://resources.premierleague.com/premierleague25/badges/${code}.svg`,
    `https://resources.premierleague.com/premierleague/badges/70/t${code}.png`,
  ];
  const img = (urls, alt, cls, label) =>
    `<img class="${cls}" src="${esc(urls[0])}" data-alt="${esc(urls.slice(1).join("|"))}" data-label="${esc(label || alt)}" alt="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer">`;
  const photo = (code, name, cls = "photo") => (code ? img(photoUrls(code), name, cls, initials(name)) : `<span class="${cls} noimg">${esc(initials(name))}</span>`);
  const badge = (code, name, cls = "badge") => (code ? img(badgeUrls(code), name, cls, name) : "");

  document.addEventListener("error", (ev) => {
    const el = ev.target;
    if (!(el instanceof HTMLImageElement) || !el.dataset.label) return;
    const rest = (el.dataset.alt || "").split("|").filter(Boolean);
    if (rest.length) { el.dataset.alt = rest.slice(1).join("|"); el.src = rest[0]; return; }
    const span = document.createElement("span");
    span.className = el.className + " noimg";
    span.textContent = el.dataset.label.length <= 3 ? el.dataset.label : initials(el.dataset.label);
    el.replaceWith(span);
  }, true);

  const fmtDate = (iso, opts) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kuala_Lumpur", ...opts });
  const deadlineText = (iso) => fmtDate(iso, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const ago = (iso) => {
    if (!iso) return "";
    const h = Math.round((Date.now() - new Date(iso)) / 36e5);
    return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
  };

  function countdown(el, iso) {
    const tick = () => {
      let s = Math.max(0, Math.floor((new Date(iso) - Date.now()) / 1000));
      const d = Math.floor(s / 86400); s -= d * 86400;
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60); s -= m * 60;
      const parts = [["d", d], ["h", h], ["m", m], ["s", s]];
      el.innerHTML = parts.map(([u, v]) => `<span class="cd-part"><b>${String(v).padStart(2, "0")}</b><i>${u}</i></span>`).join("");
    };
    tick();
    setInterval(tick, 1000);
  }

  // Cumulative tournament points per manager, for the race chart.
  function race(data) {
    return data.leaderboard.map((r) => {
      let t = 0;
      return { name: r.team_name, manager: r.manager_name, pos: r.position, series: r.gw_history.map((p) => (t += p)) };
    });
  }

  // Line chart drawn at real pixel size; colours come from CSS custom
  // properties on the container (--c1..--c5, --grid, --ink, --bg).
  function drawRace(box, data, opts = {}) {
    const svg = box.querySelector("svg");
    const lines = race(data);
    const n = Math.max(...lines.map((l) => l.series.length));
    const max = Math.ceil(Math.max(...lines.map((l) => l.series[l.series.length - 1])) / 10) * 10;
    const draw = () => {
      const W = svg.clientWidth, H = svg.clientHeight;
      if (!W || !H) return;
      const narrow = W < 520;
      const m = { t: 14, r: narrow ? 92 : 170, b: 28, l: 34 };
      const x = (i) => m.l + (i / Math.max(1, n - 1)) * (W - m.l - m.r);
      const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
      let out = "";
      for (let v = 0; v <= max; v += max > 60 ? 20 : 10) {
        out += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)" stroke-width="1"/>`;
        out += `<text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end" fill="var(--muted)" font-size="12">${v}</text>`;
      }
      for (let i = 0; i < n; i += narrow ? 3 : 1) out += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" fill="var(--muted)" font-size="12">${narrow ? "" : "GW"}${i + 1}</text>`;
      const ends = [];
      [...lines].reverse().forEach((l) => {
        const c = `var(--c${l.pos})`;
        const w = l.pos === 1 ? 3.5 : 2;
        out += `<polyline fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" points="${l.series.map((v, i) => `${x(i)},${y(v)}`).join(" ")}"/>`;
        const last = l.series.length - 1;
        out += `<circle cx="${x(last)}" cy="${y(l.series[last])}" r="${w + 1.5}" fill="${c}"/>`;
        ends.push({ y: y(l.series[last]), x: x(last), label: narrow ? l.name.slice(0, 7).trim() : l.name, v: l.series[last], c });
      });
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
      ends.forEach((e) => { out += `<text x="${e.x + 10}" y="${e.y + 4}" fill="${e.c}" font-size="13" font-weight="600">${esc(e.label)} ${pts(e.v)}</text>`; });
      svg.innerHTML = out;
    };
    const ro = new ResizeObserver(draw);
    ro.observe(svg);
  }

  async function load(base = "../") {
    const [data, extras] = await Promise.all([
      fetch(base + "data.json", { cache: "no-cache" }).then((r) => r.json()),
      fetch(base + "extras.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
    ]);
    const gws = [...data.gameweeks].sort((a, b) => b.gw - a.gw);
    const latest = gws.find((g) => g.entries.some((e) => e.gw_points > 0)) || gws[0];
    const byName = extras.players_by_name || {};
    const lead = data.leaderboard[0], second = data.leaderboard[1];
    const gwTop = [...latest.entries].sort((a, b) => b.gw_points - a.gw_points)[0];
    return {
      data, extras, latest, byName, lead, second, gwTop,
      gap: lead.tournament_points - second.tournament_points,
      nextDeadline: (extras.deadlines || []).find((d) => d.is_next) || null,
    };
  }

  // Section builders. Pages position and style them; markup uses neutral
  // class names so each stylesheet can make it look its own way.
  function sections(ctx) {
    const { data, extras, latest, byName } = ctx;
    const capCode = (n) => byName[n]?.code;
    const gwPts = Object.fromEntries(latest.entries.map((e) => [e.entry_id, e]));
    const chipName = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard", manager: "Assistant Manager" };

    const standings = `<div class="scroll"><table class="tbl standings">
      <thead><tr><th class="c-pos">#</th><th>Team</th><th class="num">Pts</th><th class="num">GW${latest.gw}</th><th class="num hide-s">Wins</th><th class="num hide-s">FPL</th><th class="num">Won</th></tr></thead>
      <tbody>${data.leaderboard.map((r) => `<tr class="p${r.position}">
        <td class="c-pos">${r.position}</td>
        <td><span class="team">${esc(r.team_name)}</span><span class="mgr">${esc(r.manager_name)}</span></td>
        <td class="num strong">${pts(r.tournament_points)}</td>
        <td class="num">${esc(gwPts[r.entry_id]?.gw_points ?? "")}</td>
        <td class="num hide-s">${pts(r.gw_wins)}</td>
        <td class="num hide-s">${r.fpl_total_points}</td>
        <td class="num">${rm(r.weekly_cash_won)}</td></tr>`).join("")}</tbody></table></div>`;

    const results = [...latest.entries].sort((a, b) => b.gw_points - a.gw_points).map((e, i) => `<li class="res r${i + 1}">
      ${photo(capCode(e.captain), e.captain, "photo cap")}
      <div class="res-body"><span class="team">${esc(e.team_name)}</span>
        <span class="meta">C: ${esc(e.captain)}${e.chip ? ` · ${esc(chipName[e.chip] || e.chip)}` : ""}${e.transfer_cost ? ` · −${e.transfer_cost} hit` : ""}</span></div>
      <div class="res-pts"><b>${e.gw_points}</b><span>+${pts(e.tournament_points)}${e.cash_prize ? ` · ${rm(e.cash_prize)}` : ""}</span></div></li>`).join("");

    const ff = latest.fun_facts || {};
    const facts = [
      ff.best_captain && ["Best captain", `${ff.best_captain.name}, ${ff.best_captain.points} pts`, ff.best_captain.team, capCode(ff.best_captain.name), ff.best_captain.name],
      ff.top_differential && ["Top differential", `${ff.top_differential.name}, ${ff.top_differential.points} pts`, ff.top_differential.team, capCode(ff.top_differential.name), ff.top_differential.name],
      ff.worst_starter && ["Blank of the week", `${ff.worst_starter.name}, ${ff.worst_starter.points} pts`, ff.worst_starter.team, capCode(ff.worst_starter.name), ff.worst_starter.name],
      ff.biggest_bench_waste && ["Left on the bench", `${ff.biggest_bench_waste.points} pts`, ff.biggest_bench_waste.team, null, ff.biggest_bench_waste.team],
    ].filter(Boolean).map(([k, v, who, code, nm]) => `<li class="fact">${photo(code, nm, "photo sm")}<div><span class="k">${esc(k)}</span><b>${esc(v)}</b><span class="who">${esc(who)}</span></div></li>`).join("");

    const playerRow = (p, stat) => `<li class="pl">${photo(p.code, p.name, "photo sm")}
      <div class="pl-body"><b>${esc(p.name)}</b><span>${esc(p.team)} · ${esc(p.pos)} · £${p.price.toFixed(1)}m</span></div>
      <span class="pl-stat">${stat(p)}</span></li>`;
    const form = (extras.form_players || []).slice(0, 5).map((p) => playerRow(p, (q) => `${q.form.toFixed(1)}<i>form</i>`)).join("");
    const tin = (extras.transfers_in || []).slice(0, 5).map((p) => playerRow(p, (q) => `${(q.transfers_in_event / 1000).toFixed(0)}k<i>in</i>`)).join("");
    const budget = (extras.budget_picks || []).slice(0, 4).map((p) => playerRow(p, (q) => `${q.form.toFixed(1)}<i>form</i>`)).join("");
    const flags = (extras.league_flags || []).map((p) => `<li class="flag">${photo(p.code, p.name, "photo sm")}
      <div class="pl-body"><b>${esc(p.name)}</b><span>${esc(p.news)}</span><span class="who">Owned by ${esc(p.owned_by.join(", "))}</span></div>
      <span class="chance">${p.chance ?? 0}%</span></li>`).join("") || `<li class="flag none">No injury or suspension flags in your league's squads.</li>`;

    const fixtures = (extras.fixtures || []).map((f) => `<li class="fx">
      <span class="fx-t">${esc(fmtDate(f.kickoff, { weekday: "short", hour: "2-digit", minute: "2-digit" }))}</span>
      <span class="fx-h">${esc(f.home)} ${badge(f.home_code, f.home)}</span><span class="fx-v">v</span><span class="fx-a">${badge(f.away_code, f.away)} ${esc(f.away)}</span></li>`).join("");

    const news = (extras.news || []).map((n) => `<li class="news-item"><a href="${esc(n.link)}" target="_blank" rel="noopener">
      ${n.image ? `<img class="news-img" src="${esc(n.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
      <span class="news-src">${esc(n.source)}${n.published ? ` · ${esc(ago(n.published))}` : ""}</span>
      <b class="news-t">${esc(n.title)}</b>${n.summary ? `<span class="news-s">${esc(n.summary)}</span>` : ""}</a></li>`).join("") || `<li class="news-item none">News headlines appear after the next refresh.</li>`;

    return { standings, results, facts, form, tin, budget, flags, fixtures, news };
  }

  function boot(base, extra) {
    load(base).then((ctx) => {
      const s = sections(ctx);
      Object.entries(s).forEach(([k, v]) => fill(k, v));
      const { data, latest, lead, second, gwTop, gap, nextDeadline } = ctx;
      text("league", data.league_name);
      text("gw", latest.gw);
      text("gw-state", latest.finished ? "final" : "provisional");
      text("lead-team", lead.team_name);
      text("lead-mgr", lead.manager_name);
      text("lead-pts", pts(lead.tournament_points));
      text("second-team", second.team_name);
      text("gap", pts(gap));
      text("gap-word", gap === 1 ? "point" : "points");
      text("gwtop-team", gwTop.team_name);
      text("gwtop-pts", gwTop.gw_points);
      text("gwtop-cap", gwTop.captain);
      text("updated", fmtDate(data.generated_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }));
      fill("gwtop-photo", photo(ctx.byName[gwTop.captain]?.code, gwTop.captain, "photo hero-photo"));
      if (nextDeadline) {
        text("next-gw", nextDeadline.gw);
        text("deadline", deadlineText(nextDeadline.deadline));
        document.querySelectorAll('[data-slot="countdown"]').forEach((el) => countdown(el, nextDeadline.deadline));
      }
      document.querySelectorAll("[data-race]").forEach((el) => drawRace(el, data));
      extra?.(ctx);
    }).catch((e) => {
      document.body.insertAdjacentHTML("afterbegin", `<p style="padding:16px">Could not load league data (${esc(e.message)}).</p>`);
    });
  }

  const fill = (slot, html) => document.querySelectorAll(`[data-slot="${slot}"]`).forEach((el) => (el.innerHTML = html));
  const text = (slot, s) => document.querySelectorAll(`[data-slot="${slot}"]`).forEach((el) => (el.textContent = s));

  return { esc, rm, pts, ord, initials, photo, badge, deadlineText, fmtDate, ago, countdown, drawRace, load, fill, text, sections, boot };
})();
