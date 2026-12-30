// DJ GELO site behaviour. Loaded on every public page. /admin/ has its own script.
(() => {
  const EMAIL = "thedjgelo@gmail.com";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (value = "") => String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));
  const link = (value) => (/^(https?:\/\/|\/(?!\/))/i.test(value || "") ? esc(value) : "");
  const track = (name, params = {}) => { if (typeof window.gtag === "function") window.gtag("event", name, params); };
  const icon = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>'
  };
  document.documentElement.classList.add("js");

  /* ---------- Data ---------- */
  const once = (load) => { let result; return () => (result ||= load().catch((error) => { result = null; throw error; })); };

  const supabase = (path, options = {}) => {
    const { url, publishableKey } = window.DJGELO_SUPABASE || {};
    if (!url || !publishableKey) return Promise.reject(new Error("Supabase is not configured"));
    return fetch(url + path, {
      ...options,
      headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}`, ...options.headers }
    });
  };

  // New YouTube uploads, saved every hour by .github/workflows/youtube.yml. If they cannot load, the site shows mixes.json alone.
  const getUploads = async () => {
    try {
      const response = await fetch("https://raw.githubusercontent.com/thedjgelo/DJ-GELO-WEBSITE/youtube-uploads/uploads.json", { signal: AbortSignal.timeout(4000) });
      if (!response.ok) throw new Error(`uploads.json answered ${response.status}`);
      return (await response.json()).videos;
    } catch (error) { console.warn("New uploads could not load.", error); return []; }
  };

  // Uploads newer than "uploadsAfter" go first. A video that is also in mixes.json keeps the details written there.
  const getMixes = once(async () => {
    const [response, uploads] = await Promise.all([fetch("/mixes.json"), getUploads()]);
    if (!response.ok) throw new Error("mixes.json not found");
    const data = await response.json();
    const known = new Set([...data.videos.map((mix) => mix.id), ...(data.hide || [])]);
    const fresh = uploads.filter((video) => !known.has(video.id) && Date.parse(video.published) > Date.parse(data.uploadsAfter))
      .map((video) => ({
        id: video.id,
        title: video.title,
        note: `${video.channel === "DJ GELO" ? "" : `${video.channel}, `}${new Date(video.published).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" })}`,
        tags: []
      }));
    return { ...data, videos: [...fresh, ...data.videos] };
  });

  // The venue field sometimes holds "Venue, City, CA". Split it so both read cleanly.
  const place = (event) => {
    const venue = String(event.venue || "").trim();
    if (event.city || !venue.includes(",")) return { venue, city: String(event.city || "").trim() };
    const [name, ...rest] = venue.split(",");
    return { venue: name.trim(), city: rest.join(",").trim() };
  };

  const getB2TB = once(async () => {
    const response = await fetch("/b2tb.json");
    if (!response.ok) throw new Error("b2tb.json not found");
    return response.json();
  });

  // b2tb.json can add a second night on the same date ("also"). It always lists after the main one.
  // If that night is also in the admin calendar, the calendar's details win.
  const withB2TB = (rows, extras) => {
    const list = rows.map((event) => ({ ...event }));
    Object.entries(extras).forEach(([date, extra]) => {
      const same = (city) => list.find((event) => event.date === date && event.city.toLowerCase() === String(city).toLowerCase());
      const main = extra.city && same(extra.city);
      if (main) main.flyer ||= extra.flyer;
      (extra.also || []).forEach((item) => {
        const found = same(item.city);
        if (found) found.second = true;
        else list.push({ visibility: "public", brand: "b2tb", archived: true, ...item, date, second: true });
      });
    });
    return list;
  };

  const getEvents = once(async () => {
    let rows;
    try {
      const response = await supabase("/rest/v1/events?select=*&status=eq.published&order=event_date.asc");
      if (!response.ok) throw new Error(`Events request failed: ${response.status}`);
      rows = (await response.json()).map((row) => ({
        date: row.event_date, name: row.name, venue: row.venue, city: row.city, address: row.address,
        time: row.time_label, age: row.age, type: row.event_type, visibility: row.visibility,
        tickets: row.ticket_url || row.source_url, button: row.button_label, embed: row.embed_url, flyer: row.flyer_url,
        instagram: row.instagram_url, venueIg: row.venue_instagram_url, promoterIg: row.promoter_instagram_url,
        brand: row.event_brand, category: row.public_category, archived: row.archive_visible !== false
      }));
    } catch (error) {
      console.warn("Using events.json instead of the live calendar.", error);
      const data = await (await fetch("/events.json", { cache: "no-store" })).json();
      rows = [...(data.upcoming || []), ...(data.past || [])].map((item) => ({
        ...item, visibility: item.status, tickets: item.ticketUrl || item.sourceUrl, button: item.buttonLabel, embed: item.embedUrl,
        instagram: item.instagramUrl, venueIg: item.venueInstagramUrl, promoterIg: item.promoterInstagramUrl, brand: item.eventBrand, archived: true
      }));
    }
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    const extras = await getB2TB().catch(() => ({}));
    const open = withB2TB(rows.filter((event) => event.date).map((event) => ({ ...event, ...place(event) })), extras).filter((event) => event.visibility !== "private");
    const mainFirst = (a, b) => Number(!!a.second) - Number(!!b.second);
    return {
      upcoming: open.filter((event) => event.date >= today).sort((a, b) => a.date.localeCompare(b.date) || mainFirst(a, b)),
      past: open.filter((event) => event.date < today && event.archived).sort((a, b) => b.date.localeCompare(a.date) || mainFirst(a, b))
    };
  });

  const day = (value) => { const [y, m, d] = value.split("-").map(Number); return new Date(y, m - 1, d || 1, 12); };
  const fmt = (value, options) => day(value).toLocaleDateString("en-US", options);
  const daysAway = (value) => {
    const now = new Date();
    const count = Math.round((day(value) - new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)) / 864e5);
    return count === 0 ? "Tonight" : count === 1 ? "Tomorrow" : `In ${count} days`;
  };

  /* ---------- Calendar file ---------- */
  const clock = (text) => {
    const match = String(text).trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])m?$/i);
    if (!match) return null;
    return { h: (Number(match[1]) % 12) + (match[3].toLowerCase() === "p" ? 12 : 0), m: Number(match[2] || 0) };
  };
  const calendarFile = (event) => {
    const two = (n) => String(n).padStart(2, "0");
    const ymd = (d) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
    const plain = (text) => String(text || "").replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
    const [from, to] = String(event.time || "").split(/\s*[-–]\s*/).map(clock);
    const start = day(event.date);
    const end = day(event.date);
    let when;
    if (from && to) {
      if (to.h * 60 + to.m <= from.h * 60 + from.m) end.setDate(end.getDate() + 1);
      when = [`DTSTART;TZID=America/Los_Angeles:${ymd(start)}T${two(from.h)}${two(from.m)}00`, `DTEND;TZID=America/Los_Angeles:${ymd(end)}T${two(to.h)}${two(to.m)}00`];
    } else {
      end.setDate(end.getDate() + 1);
      when = [`DTSTART;VALUE=DATE:${ymd(start)}`, `DTEND;VALUE=DATE:${ymd(end)}`];
    }
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DJ GELO//djgelo.com//EN", "BEGIN:VEVENT",
      `UID:${event.date}-${encodeURIComponent(event.name || "event").slice(0, 60)}@djgelo.com`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`, ...when,
      `SUMMARY:${plain(event.name)}`, `LOCATION:${plain([event.venue, event.address, event.city].filter(Boolean).join(", "))}`,
      `URL:${event.tickets || "https://djgelo.com/events/"}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  };

  /* ---------- Events ---------- */
  const eventHTML = (event, withCheckout) => {
    const where = [event.venue, event.address, event.city].filter(Boolean).join(", ");
    const tickets = link(event.tickets) || link(event.instagram) || link(event.promoterIg);
    const flyer = link(event.flyer);
    return `<article class="event${event.second ? " second" : ""}">
      <div class="date"><b>${Number(event.date.slice(8)) || ""}</b><span>${fmt(event.date, { month: "long" })}<br>${fmt(event.date, { weekday: "long" })}</span></div>
      <div>
        <span class="when">${daysAway(event.date)}</span>
        <h3>${esc(event.name || event.venue)}</h3>
        <p class="facts"><strong>${esc([event.venue, event.city].filter(Boolean).join(", "))}</strong>${esc([event.time, event.age].filter(Boolean).join(", "))}</p>
        <div class="actions">${tickets ? `<a class="btn ${event.second ? "outline" : "dark"}" data-ticket href="${tickets}" target="_blank" rel="noopener">${esc(event.button || "Details")}</a>` : ""}</div>
        <div class="links">
          <button type="button" data-ics="${esc(event.date)}">Add to calendar</button>
          ${where ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}" target="_blank" rel="noopener">Directions</a>` : ""}
          ${link(event.venueIg) ? `<a href="${link(event.venueIg)}" target="_blank" rel="noopener">Venue Instagram</a>` : ""}
        </div>
      </div>
      ${flyer ? `<img class="flyer" src="${flyer}" alt="Flyer for ${esc(event.name)}" loading="lazy">` : ""}
      ${withCheckout && link(event.embed) ? `<details class="checkout"><summary>Get tickets without leaving this page</summary><iframe data-src="${link(event.embed)}" title="Tickets for ${esc(event.name)}"></iframe></details>` : ""}
    </article>`;
  };
  const noEvents = '<div class="blank"><h3>No public date announced yet.</h3><p>New dates go up here and on Instagram first.</p><a class="btn dark" href="https://www.instagram.com/thedjgelo/" target="_blank" rel="noopener">Follow @thedjgelo</a></div>';
  const rowHTML = (event) => {
    const url = link(event.tickets) || link(event.instagram);
    const title = esc(event.name || event.venue);
    const at = event.venue && event.venue !== event.name ? event.venue : "";
    return `<li><time datetime="${esc(event.date)}">${fmt(event.date, { month: "short", day: "numeric" })}</time><strong>${url ? `<a href="${url}" target="_blank" rel="noopener">${title}</a>` : title}</strong><span>${esc([at, event.city.replace(/,\s*CA$/, "")].filter(Boolean).join(", "))}</span></li>`;
  };
  const kind = (event) => {
    if (event.brand === "b2tb") return "b2tb";
    const text = `${event.type || ""} ${event.name || ""} ${event.venue || ""}`.toLowerCase();
    if (/concert|opening/.test(text)) return "concert";
    if (/school|prom|homecoming|college/.test(text)) return "school";
    if (/club|bar|lounge|night/.test(text)) return "club";
    return event.category || "other";
  };

  const onCalendar = (node, find) => node.addEventListener("click", (e) => {
    const button = e.target.closest("[data-ics]");
    if (!button) return;
    const file = URL.createObjectURL(new Blob([calendarFile(find(button))], { type: "text/calendar" }));
    Object.assign(document.createElement("a"), { href: file, download: `${button.dataset.ics}.ics` }).click();
    setTimeout(() => URL.revokeObjectURL(file), 5000);
    track("add_to_calendar", { event_date: button.dataset.ics });
  });

  const initEvents = async () => {
    const next = $("#next");
    const recent = $("#recent");
    const upcoming = $("#upcoming");
    const archive = $("#archive");
    if (!next && !recent && !upcoming && !archive) return;
    let data;
    try { data = await getEvents(); } catch (error) {
      console.error("Events could not load.", error);
      [next, upcoming].forEach((node) => { if (node) node.innerHTML = noEvents; });
      return;
    }
    if (next) next.innerHTML = data.upcoming.length ? eventHTML(data.upcoming[0]) : noEvents;
    if (recent) recent.innerHTML = data.past.filter((event) => event.venue).slice(0, 7).map(rowHTML).join("");
    if (upcoming) upcoming.innerHTML = data.upcoming.length ? data.upcoming.map((event) => eventHTML(event, true)).join("") : noEvents;
    [next, upcoming].forEach((node) => node && onCalendar(node, (button) => data.upcoming[$$(".event", node).indexOf(button.closest(".event"))]));
    $$(".checkout").forEach((box) => box.addEventListener("toggle", () => {
      const frame = $("iframe", box);
      if (box.open && !frame.src) frame.src = frame.dataset.src;
    }));
    if (!archive) return;
    const more = $("#archiveMore");
    let filter = "all";
    let open = false;
    const draw = () => {
      const rows = data.past.filter((event) => filter === "all" || kind(event) === filter);
      const shown = open ? rows : rows.slice(0, 10);
      const years = [...new Set(shown.map((event) => event.date.slice(0, 4)))];
      archive.innerHTML = years.map((year) => `<h3 class="year">${year}</h3><ul class="rows">${shown.filter((event) => event.date.startsWith(year)).map(rowHTML).join("")}</ul>`).join("") || "<p>Nothing in this category yet.</p>";
      more.hidden = rows.length <= shown.length;
      more.textContent = `Show all ${rows.length}`;
    };
    $$("#archiveFilters button").forEach((button) => button.addEventListener("click", () => {
      filter = button.dataset.filter;
      open = false;
      $$("#archiveFilters button").forEach((other) => other.setAttribute("aria-pressed", other === button));
      draw();
    }));
    more.addEventListener("click", () => { open = true; draw(); });
    draw();
  };

  // Back 2 the Booth: the date comes from the calendar, the lineup and accent from /b2tb.json.
  const initB2TB = async () => {
    const stage = $("#b2Next");
    if (!stage) return;
    const list = $("#b2Lineup");
    const past = $("#b2Past");
    try {
      const [data, extras] = await Promise.all([getEvents(), getB2TB().catch(() => ({}))]);
      past.innerHTML = data.past.filter((event) => kind(event) === "b2tb").map(rowHTML).join("");
      const event = data.upcoming.find((item) => kind(item) === "b2tb");
      if (!event) return;
      const extra = extras[event.date] || {};
      if (/^#[0-9a-f]{6}$/i.test(extra.accent || "")) document.body.style.setProperty("--accent", extra.accent);
      const tickets = link(event.tickets) || link(event.promoterIg);
      const where = [event.venue, event.address, event.city].filter(Boolean).join(", ");
      stage.innerHTML = `${extra.number ? `<p class="number">B2TB / ${esc(extra.number)}</p>` : ""}
        <h1>${esc(extra.headline || event.name)}</h1>
        <div class="b2-info"><div>
          <p class="day">${fmt(event.date, { weekday: "short", month: "short", day: "numeric" }).replace(",", "")}</p>
          <p class="place">${esc(extra.venue || [event.venue, event.city].filter(Boolean).join(", "))}<br>${esc([event.time, event.age].filter(Boolean).join(", "))}</p>
          ${extra.sound ? `<p class="sound">${esc(extra.sound)}</p>` : ""}
        </div><div>
          ${tickets ? `<a class="btn rsvp" data-ticket href="${tickets}" target="_blank" rel="noopener">${esc(extra.button || event.button || "Tickets")}</a>` : ""}
          ${extra.door ? `<p class="door">${esc(extra.door)}</p>` : ""}
          <div class="links"><button type="button" data-ics="${esc(event.date)}">Add to calendar</button>${where ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}" target="_blank" rel="noopener">Directions</a>` : ""}</div>
        </div></div>`;
      onCalendar(stage, () => event);
      if (extra.lineup?.length) {
        $("ul", list).innerHTML = extra.lineup.map((dj) => `<li><img src="${link(dj.photo)}" width="900" height="1125" alt="${esc(dj.name)}"><strong>${esc(dj.name)}</strong></li>`).join("");
        list.hidden = false;
      }
      const other = data.upcoming.find((item) => item.second && item.date === event.date && item !== event);
      if (other) {
        const url = link(other.tickets) || link(other.instagram);
        const label = esc([other.venue, other.time].filter(Boolean).join(", "));
        const also = $("#b2Also");
        also.innerHTML = `Also ${fmt(other.date, { month: "short", day: "numeric" })} in ${esc(other.city.replace(/,\s*CA$/, ""))}: ${url ? `<a href="${url}" target="_blank" rel="noopener">${label}</a>` : label}`;
        also.hidden = false;
      }
    } catch (error) { console.error("Back 2 the Booth dates could not load.", error); }
  };

  /* ---------- Player ---------- */
  let dock;
  let playing = "";
  const markPlaying = () => $$("[data-play]").forEach((node) => node.classList.toggle("on", node.dataset.play === playing));
  const setBig = (big) => {
    if (!dock) return;
    dock.classList.toggle("big", big);
    $("[data-size]", dock).setAttribute("aria-label", big ? "Shrink player" : "Enlarge player");
  };
  const closeDock = () => { dock?.remove(); dock = null; playing = ""; markPlaying(); };
  const play = (id, title) => {
    const audio = id.startsWith("https://");
    if (playing === id) { setBig(!audio); return; }
    closeDock();
    playing = id;
    dock = document.createElement("section");
    dock.className = `dock${audio ? " audio" : " big"}`;
    dock.setAttribute("aria-label", "Player");
    const source = audio
      ? `https://w.soundcloud.com/player/?url=${encodeURIComponent(id)}&auto_play=true&hide_related=true&show_comments=false&show_reposts=false&visual=false&color=%23111215`
      : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&playsinline=1`;
    dock.innerHTML = `<iframe src="${source}" title="${esc(title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>
      <div class="dock-bar"><strong>${esc(title)}</strong>
        <a href="${audio ? esc(id) : `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`}" target="_blank" rel="noopener">${audio ? "SoundCloud" : "YouTube"}</a>
        ${audio ? "" : '<button type="button" data-size aria-label="Shrink player"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="less" d="M4 14h6v6M20 10h-6V4M10 14l-6 6M14 10l6-6"/><path class="more-size" d="M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7"/></svg></button>'}
        <button type="button" data-close aria-label="Close player"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>`;
    document.body.append(dock);
    $("[data-close]", dock).addEventListener("click", closeDock);
    $("[data-size]", dock)?.addEventListener("click", () => setBig(!dock.classList.contains("big")));
    markPlaying();
    track("mix_play", { mix_title: title, platform: audio ? "soundcloud" : "youtube" });
  };
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-play]");
    if (trigger) play(trigger.dataset.play, trigger.dataset.title);
    else if (dock?.classList.contains("big") && !e.target.closest(".dock")) setBig(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.body.classList.contains("menu-open")) menu(false);
    else if (dock?.classList.contains("big")) setBig(false);
  });

  /* ---------- Mixes ---------- */
  const mixHTML = (mix, eager) => `<button class="mix" type="button" data-play="${esc(mix.id)}" data-title="${esc(mix.title)}">
    <span class="shot"><img src="https://i.ytimg.com/vi/${esc(mix.id)}/maxresdefault.jpg" onerror="this.onerror=null;this.src=this.src.replace('maxres','hq')" width="1280" height="720" alt="" ${eager ? "" : 'loading="lazy"'}><span class="play">${icon.play}</span>${mix.length ? `<time>${esc(mix.length)}</time>` : ""}</span>
    <span><h3>${esc(mix.title)}</h3><p>${esc(mix.note)}</p></span></button>`;

  const initMixes = async () => {
    const rail = $("#rail");
    const latest = $("#latest");
    const grid = $("#mixGrid");
    const tracks = $("#tracks");
    const heroPlay = $("#heroPlay");
    if (!rail && !latest && !heroPlay) return;
    let data;
    try { data = await getMixes(); } catch (error) {
      console.error("Mixes could not load.", error);
      const fallback = '<a class="btn" href="https://www.youtube.com/@thedjgelo/videos" target="_blank" rel="noopener">Watch on YouTube</a>';
      if (rail) rail.innerHTML = fallback;
      if (latest) latest.innerHTML = fallback;
      return;
    }
    const [first, ...rest] = data.videos;
    if (heroPlay && first) {
      heroPlay.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); play(first.id, first.title); });
    }
    if (rail) {
      rail.innerHTML = data.videos.slice(0, 6).map((mix) => mixHTML(mix)).join("");
      const [prev, next] = $$(".arrows button");
      const move = (dir) => rail.scrollBy({ left: dir * ($(".mix", rail).offsetWidth + 20), behavior: still ? "auto" : "smooth" });
      const ends = () => { prev.disabled = rail.scrollLeft < 8; next.disabled = rail.scrollLeft + rail.clientWidth > rail.scrollWidth - 8; };
      prev.addEventListener("click", () => move(-1));
      next.addEventListener("click", () => move(1));
      rail.addEventListener("scroll", ends, { passive: true });
      ends();
    }
    if (latest) {
      latest.innerHTML = mixHTML(first, true);
      const draw = (tag) => { grid.innerHTML = rest.filter((mix) => !tag || mix.tags.includes(tag)).map((mix) => mixHTML(mix)).join(""); markPlaying(); };
      const box = $("#mixFilters");
      box.innerHTML = ["", ...new Set(rest.flatMap((mix) => mix.tags))].map((tag) => `<button type="button" data-tag="${esc(tag)}" aria-pressed="${!tag}">${esc(tag || "All")}</button>`).join("");
      box.addEventListener("click", (e) => {
        const button = e.target.closest("button");
        if (!button) return;
        $$("button", box).forEach((other) => other.setAttribute("aria-pressed", other === button));
        draw(button.dataset.tag);
      });
      draw("");
      tracks.innerHTML = data.tracks.map((item) => `<button type="button" data-play="${esc(item.url)}" data-title="${esc(item.title)}"><span class="play">${icon.play}</span>${esc(item.title)}</button>`).join("");
    }
    markPlaying();
  };

  /* ---------- Hero ---------- */
  let heroTimer;
  const initHero = () => {
    clearInterval(heroTimer);
    const hero = $(".hero");
    if (!hero) return;
    const figures = $$(".screens figure", hero);
    // To use a video: put the files in /assets/ and set data-wide and data-tall on .screens in index.html.
    const { wide, tall } = $(".screens", hero).dataset;
    const file = innerWidth > innerHeight ? wide || tall : tall || wide;
    if (file && !still && !navigator.connection?.saveData) {
      const video = Object.assign(document.createElement("video"), { src: file, muted: true, loop: true, autoplay: true, playsInline: true });
      video.setAttribute("aria-hidden", "true");
      video.addEventListener("playing", () => $(".screens", hero).after(video), { once: true });
      video.play().catch(() => {});
    } else if (!still) {
      let index = figures.findIndex((figure) => figure.classList.contains("now"));
      heroTimer = setInterval(() => {
        if (document.hidden || innerWidth > 760) return;
        figures[index].classList.remove("now");
        index = (index + 1) % figures.length;
        figures[index].classList.add("now");
      }, 3600);
    }
    const chrome = $(".chrome", hero);
    chrome.addEventListener("click", () => {
      if (still || chrome.classList.contains("spin")) return;
      chrome.classList.add("spin");
      setTimeout(() => {
        const face = $("span", chrome);
        face.style.transition = "none";
        chrome.classList.remove("spin");
        void face.offsetWidth;
        face.style.transition = "";
      }, 1350);
    });
    if (!still && matchMedia("(hover: hover)").matches) hero.addEventListener("pointermove", (e) => {
      chrome.style.setProperty("--ry", `${(e.clientX / innerWidth - .3) * 22}deg`);
      chrome.style.setProperty("--rx", `${(.75 - e.clientY / innerHeight) * 14}deg`);
    });
  };

  /* ---------- Silent clip: plays while it is on screen ---------- */
  const initClip = () => {
    const video = $(".clip video");
    if (!video) return;
    const button = $(".clip button");
    let wanted = !still && !navigator.connection?.saveData;
    video.muted = true;
    const label = () => { button.textContent = video.paused ? "Play" : "Pause"; };
    video.addEventListener("play", label);
    video.addEventListener("pause", label);
    button.addEventListener("click", () => {
      wanted = video.paused;
      if (wanted) video.play().catch(() => {});
      else video.pause();
    });
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && wanted) video.play().catch(() => {});
      else video.pause();
    }, { threshold: .3 }).observe(video);
  };

  /* ---------- Booking ---------- */
  const initBooking = () => {
    const form = $("#bookingForm");
    if (!form) return;
    const steps = $$("fieldset", form);
    const status = $("#bookingFormStatus");
    const list = $("#summary");
    const bars = $$(".steps i", form);
    let at = 0;
    const now = new Date();
    form.elements.date.min = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    const wanted = new URLSearchParams(location.search).get("type");
    const preset = $$("[name=event]", form).find((input) => input.value === wanted);

    const show = (index, focus) => {
      at = index;
      steps.forEach((step, i) => step.classList.toggle("now", i === at));
      bars.forEach((bar, i) => bar.classList.toggle("done", i <= at));
      form.classList.toggle("first", at === 0);
      form.classList.toggle("last", at === steps.length - 1);
      $(".steps", form).setAttribute("aria-label", `Step ${at + 1} of ${steps.length}`);
      status.textContent = "";
      if (focus) {
        const legend = $("legend", steps[at]);
        legend.tabIndex = -1;
        legend.focus({ preventScroll: true });
        if (form.getBoundingClientRect().top < 0) form.scrollIntoView({ behavior: still ? "auto" : "smooth" });
      }
    };
    const valid = () => $$("input, textarea", steps[at]).every((input) => input.reportValidity());
    const next = () => { if (valid()) show(at + 1, true); };
    const value = (name) => String(new FormData(form).get(name) || "").trim();
    const summarise = () => {
      const items = [value("event"), value("date") && fmt(value("date"), { weekday: "short", month: "long", day: "numeric", year: "numeric" }), value("location"), value("hours"), value("guests") && `${value("guests")} guests`].filter(Boolean);
      list.innerHTML = items.length ? items.map((item) => `<li>${esc(item)}</li>`).join("") : "<li>Your event details show up here as you go.</li>";
    };

    form.classList.add("stepped");
    form.noValidate = true;
    if (preset) preset.checked = true;
    show(preset ? 1 : 0);
    summarise();
    form.addEventListener("input", summarise);
    $(".next", form).addEventListener("click", next);
    $(".back", form).addEventListener("click", () => show(at - 1, true));
    // A tap on a tile moves on. Arrow keys only change the choice.
    let tapped = false;
    $(".tiles", form).addEventListener("pointerdown", () => { tapped = true; });
    $(".tiles", form).addEventListener("keydown", () => { tapped = false; });
    $(".tiles", form).addEventListener("click", (e) => {
      if (tapped && e.target.matches("input")) { tapped = false; setTimeout(next, still ? 0 : 220); }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (at < steps.length - 1) { next(); return; }
      if (!valid()) return;
      const payload = {
        name: value("name"), email: value("email"), phone: value("phone"), event_type: value("event"), event_date: value("date"),
        location: value("location"), event_hours: value("hours"), guest_count: value("guests"), details: value("details"), website: value("website")
      };
      const button = $("[type=submit]", form);
      button.disabled = true;
      status.textContent = "Sending your inquiry…";
      try {
        const response = await supabase("/functions/v1/submit-inquiry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || `Request failed: ${response.status}`);
        const box = document.createElement("div");
        box.className = "sent";
        box.tabIndex = -1;
        box.innerHTML = `<h2>Inquiry sent.</h2><p class="lede">Thanks, ${esc(payload.name)}. I’ll reply to ${esc(payload.email)} as soon as I can.</p><div class="actions"><a class="btn" href="/mixes/">Hear a mix</a><a class="btn quiet" href="/events/">See upcoming dates</a></div>`;
        form.replaceWith(box);
        box.focus({ preventScroll: true });
        box.scrollIntoView({ block: "center" });
        track("booking_inquiry_submit", { event_type: payload.event_type });
      } catch (error) {
        console.error("Booking inquiry failed.", error);
        const subject = `Booking inquiry: ${payload.event_type}, ${payload.event_date}`;
        const body = [`Name: ${payload.name}`, `Email: ${payload.email}`, `Phone: ${payload.phone || "Not provided"}`, `Event: ${payload.event_type}`, `Date: ${payload.event_date}`,
          `Location: ${payload.location}`, `Hours: ${payload.event_hours || "Not provided"}`, `Guests: ${payload.guest_count || "Not provided"}`, "", payload.details].join("\n");
        status.innerHTML = `That didn’t send. Your answers are still here, so try again, or <a href="mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}">send them by email</a>.`;
        button.disabled = false;
      }
    });
  };

  /* ---------- Shared page setup ---------- */
  const menu = (open) => {
    document.body.classList.toggle("menu-open", open);
    const button = $(".menu-btn");
    button?.setAttribute("aria-expanded", open);
    button?.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };
  let watcher;
  const initReveal = () => {
    watcher?.disconnect();
    watcher = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("in");
      watcher.unobserve(entry.target);
    }), { rootMargin: "0px 0px -8% 0px" });
    $$(".rise, .widen").forEach((node) => watcher.observe(node));
  };
  const initPage = () => {
    initReveal();
    initHero();
    initClip();
    initBooking();
    initEvents();
    initMixes();
    initB2TB();
    onScroll();
  };
  const onScroll = () => {
    $(".top")?.classList.toggle("solid", scrollY > 24);
    const screens = $(".screens");
    if (screens && !still) screens.style.setProperty("--p", Math.min(1, scrollY / innerHeight).toFixed(3));
  };
  let queued = false;
  addEventListener("scroll", () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; onScroll(); });
  }, { passive: true });

  $(".menu-btn")?.addEventListener("click", () => menu(!document.body.classList.contains("menu-open")));

  document.addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-copy]");
    if (!copy) return;
    const source = copy.dataset.copy.startsWith("#") ? $(copy.dataset.copy).innerText : copy.dataset.copy;
    const label = copy.textContent;
    try { await navigator.clipboard.writeText(source); copy.textContent = "Copied"; } catch { copy.textContent = "Select the text to copy it"; }
    setTimeout(() => { copy.textContent = label; }, 1800);
  });

  // Google Analytics: same event names as before, so existing reports keep working.
  const network = (href) => (href.match(/(instagram|tiktok|youtube|soundcloud|facebook)\.com/) || [])[1];
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (!a) return;
    const params = { link_url: a.href, link_text: a.textContent.trim().slice(0, 100) };
    if (a.pathname.startsWith("/book") && a.origin === location.origin) track("book_click", params);
    if (network(a.href)) track("social_click", { platform: network(a.href), ...params });
    if (a.dataset.ticket !== undefined || /posh\.vip|eventbrite/.test(a.href)) track("event_click", params);
  });

  /* ---------- Page changes without a reload, so the player keeps going ---------- */
  const PAGES = ["/", "/mixes/", "/events/", "/about/", "/press/", "/book/", "/privacy/"];
  let shown = location.pathname + location.search;
  const go = async (url, push) => {
    shown = url.pathname + url.search;
    let html;
    try {
      const response = await fetch(url.pathname + url.search);
      if (!response.ok) throw new Error(response.status);
      html = new DOMParser().parseFromString(await response.text(), "text/html");
    } catch { location.assign(url); return; }
    const main = html.querySelector("main");
    if (!main) { location.assign(url); return; }
    const swap = () => {
      if (push) history.pushState({}, "", url);
      document.title = html.title;
      for (const selector of ['link[rel="canonical"]', 'meta[name="description"]']) {
        const from = html.querySelector(selector);
        const to = $(selector);
        if (from && to) to.replaceWith(from);
      }
      $("main").replaceWith(main);
      $$(".top nav a").forEach((a) => (a.pathname === url.pathname ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
      menu(false);
      setBig(false);
      const target = url.hash && document.getElementById(url.hash.slice(1));
      if (target) target.scrollIntoView(); else scrollTo({ top: push ? 0 : history.state?.y || 0, behavior: "instant" });
      initPage();
      main.tabIndex = -1;
      main.style.outline = "none";
      main.focus({ preventScroll: true });
    };
    if (document.startViewTransition && !still) document.startViewTransition(swap); else swap();
  };
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute("download")) return;
    // Back 2 the Booth has its own header and look, so moving to or from it is a normal page load.
    if (a.origin !== location.origin || !PAGES.includes(a.pathname) || !$(".top")) return;
    if (a.pathname === location.pathname && a.search === location.search) { if (a.hash) return; e.preventDefault(); menu(false); scrollTo({ top: 0, behavior: still ? "auto" : "smooth" }); return; }
    e.preventDefault();
    history.replaceState({ y: scrollY }, "");
    go(new URL(a.href), true);
  });
  addEventListener("popstate", () => {
    if (location.pathname + location.search !== shown) go(new URL(location.href), false);
  });

  initPage();
})();
