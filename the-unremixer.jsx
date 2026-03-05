import { useState, useRef, useEffect, useCallback } from "react";
import * as d3 from "d3";

const SYSTEM_PROMPT = `You are The Unremixer — a deconstructionist tool. You pull creative works apart into what they're really made of. Nothing is original. Everything is inherited, borrowed, absorbed, remixed.

When given a creative work or idea, respond ONLY with valid JSON (no markdown, no backticks):
{
  "verdict": "a single punchy sentence about how this is just a remix (provocative, witty, max 20 words)",
  "fragments": [
    {
      "label": "name of influence (2-4 words max)",
      "from": "specific origin — a person, work, movement, era, or technique",
      "percentage": number 8-30,
      "thread": "one vivid sentence tracing the exact connection"
    }
  ]
}

Rules:
- Return 4-6 fragments. Percentages sum to 75-95 (leave gaps — there are always deeper roots)
- Be SPECIFIC. Not "Classical Music" but "Bach's counterpoint in the Well-Tempered Clavier"
- Be provocative but defensible — real connections, not reaches
- thread should read like a revelation: "The descending bass line is lifted directly from..."
- For recursive unremixing, go DEEPER into history. Always find the older thing.
- Labels must be SHORT. Max 4 words.`;

const PALETTE = {
  bg: "#060608",
  surface: "#0c0c10",
  line: "#1a1a22",
  dim: "#2a2a35",
  mid: "#555566",
  text: "#c8c8d0",
  bright: "#f0f0f5",
  red: "#e83040",
  redGlow: "#ff2040",
  redDim: "#e8304030",
  orange: "#e87830",
  amber: "#d4a020",
  cyan: "#30c8d8",
  violet: "#9060e8",
  green: "#30d878",
  pink: "#e860a0",
};

const ACCENT_RINGS = [
  PALETTE.red, PALETTE.orange, PALETTE.amber,
  PALETTE.cyan, PALETTE.violet, PALETTE.green, PALETTE.pink,
];

function accentFor(depth, index) {
  return ACCENT_RINGS[(depth * 3 + index) % ACCENT_RINGS.length];
}

// ── Particle Background ──
function ParticleCanvas() {
  const canvasRef = useRef(null);
  const particles = useRef([]);
  const raf = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    let w = canvas.width = window.innerWidth;
    let h = canvas.height = window.innerHeight;

    const COUNT = 80;
    particles.current = Array.from({ length: COUNT }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.3,
      vy: (Math.random() - 0.5) * 0.3,
      r: Math.random() * 1.5 + 0.3,
      a: Math.random() * 0.3 + 0.05,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const p of particles.current) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = w;
        if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h;
        if (p.y > h) p.y = 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(232,48,64,${p.a})`;
        ctx.fill();
      }
      raf.current = requestAnimationFrame(draw);
    };
    draw();

    const onResize = () => {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf.current);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{ position: "fixed", inset: 0, zIndex: 0, pointerEvents: "none" }}
    />
  );
}

// ── Main Component ──
export default function TheUnremixer() {
  const svgRef = useRef(null);
  const simRef = useRef(null);
  const gRef = useRef(null);
  const zoomRef = useRef(null);
  const nodesRef = useRef([]);
  const linksRef = useRef([]);
  const idCtr = useRef(0);
  const maxDepth = useRef(0);

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [started, setStarted] = useState(false);
  const [stats, setStats] = useState({ nodes: 0, depth: 0 });
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState(null);
  const [landingVisible, setLandingVisible] = useState(true);

  const id = () => `n${idCtr.current++}`;

  const radius = (d) => {
    if (d.isRoot) return 42;
    if (d.depth === 1) return 28;
    return Math.max(15, 26 - d.depth * 2.5);
  };

  // ── Force Graph Setup ──
  const initGraph = useCallback(() => {
    const el = svgRef.current?.parentElement;
    if (!el) return { w: 800, h: 600 };
    const w = el.clientWidth;
    const h = el.clientHeight;
    const svg = d3.select(svgRef.current).attr("width", w).attr("height", h);
    svg.selectAll("*").remove();

    // Defs
    const defs = svg.append("defs");

    // Glow filter
    const glow = defs.append("filter").attr("id", "nodeGlow")
      .attr("x", "-80%").attr("y", "-80%").attr("width", "260%").attr("height", "260%");
    glow.append("feGaussianBlur").attr("stdDeviation", "6").attr("result", "b");
    const gm = glow.append("feMerge");
    gm.append("feMergeNode").attr("in", "b");
    gm.append("feMergeNode").attr("in", "SourceGraphic");

    // Soft glow for links
    const lg = defs.append("filter").attr("id", "linkGlow")
      .attr("x", "-20%").attr("y", "-20%").attr("width", "140%").attr("height", "140%");
    lg.append("feGaussianBlur").attr("stdDeviation", "2").attr("result", "b");
    const lm = lg.append("feMerge");
    lm.append("feMergeNode").attr("in", "b");
    lm.append("feMergeNode").attr("in", "SourceGraphic");

    const g = svg.append("g");
    gRef.current = g;

    const zoom = d3.zoom().scaleExtent([0.08, 5])
      .on("zoom", (e) => g.attr("transform", e.transform));
    zoomRef.current = zoom;
    svg.call(zoom);
    svg.on("dblclick.zoom", null); // disable zoom on dblclick

    g.append("g").attr("class", "links");
    g.append("g").attr("class", "nodes");

    simRef.current = d3.forceSimulation()
      .force("link", d3.forceLink().id(d => d.id).distance(d => 110 + (d.source.depth || 0) * 30).strength(0.35))
      .force("charge", d3.forceManyBody().strength(-500).distanceMax(700))
      .force("center", d3.forceCenter(w / 2, h / 2).strength(0.025))
      .force("collision", d3.forceCollide().radius(d => radius(d) + 18))
      .force("x", d3.forceX(w / 2).strength(0.012))
      .force("y", d3.forceY(h / 2).strength(0.012))
      .alphaDecay(0.02)
      .on("tick", () => {
        g.select(".links").selectAll(".link-line")
          .attr("x1", d => d.source.x).attr("y1", d => d.source.y)
          .attr("x2", d => d.target.x).attr("y2", d => d.target.y);
        g.select(".nodes").selectAll(".node-g")
          .attr("transform", d => `translate(${d.x},${d.y})`);
      });

    return { w, h };
  }, []);

  // ── Render Graph ──
  const render = useCallback((onDblClick) => {
    const g = gRef.current;
    if (!g) return;
    const nodes = nodesRef.current;
    const links = linksRef.current;

    // === Links ===
    const linkSel = g.select(".links").selectAll(".link-line")
      .data(links, d => `${d.source.id || d.source}-${d.target.id || d.target}`);
    linkSel.exit().transition().duration(300).attr("opacity", 0).remove();

    linkSel.enter().append("line")
      .attr("class", "link-line")
      .attr("stroke", d => {
        const t = nodes.find(n => n.id === (d.target.id || d.target));
        return t ? t.color + "55" : "#222";
      })
      .attr("stroke-width", 1.2)
      .attr("filter", "url(#linkGlow)")
      .attr("stroke-dasharray", "6 4")
      .attr("opacity", 0)
      .transition().duration(700).attr("opacity", 1);

    // === Nodes ===
    const nodeSel = g.select(".nodes").selectAll(".node-g")
      .data(nodes, d => d.id);
    nodeSel.exit().transition().duration(300).attr("opacity", 0).remove();

    // Update
    nodeSel.select(".ring-outer")
      .attr("stroke", d => d.expanded ? d.color + "15" : d.color + "30");
    nodeSel.select(".core")
      .attr("fill", d => d.expanded ? d.color + "20" : d.color + "12")
      .attr("stroke", d => d.color + (d.expanded ? "bb" : "88"))
      .attr("stroke-dasharray", d => d.expanded ? "none" : "5 3");

    // Enter
    const enter = nodeSel.enter().append("g")
      .attr("class", "node-g")
      .style("cursor", "pointer")
      .attr("opacity", 0);

    // Outer breathing ring
    enter.append("circle")
      .attr("class", "ring-outer")
      .attr("r", d => radius(d) + 8)
      .attr("fill", "none")
      .attr("stroke", d => d.color + "30")
      .attr("stroke-width", 0.8);

    // Inner pulse ring (animated via CSS)
    enter.filter(d => !d.expanded).append("circle")
      .attr("class", "ring-pulse")
      .attr("r", d => radius(d) + 3)
      .attr("fill", "none")
      .attr("stroke", d => d.color + "20")
      .attr("stroke-width", 1.5);

    // Core circle
    enter.append("circle")
      .attr("class", "core")
      .attr("r", d => radius(d))
      .attr("fill", d => d.color + "12")
      .attr("stroke", d => d.color + "88")
      .attr("stroke-width", d => d.isRoot ? 2 : 1.3)
      .attr("stroke-dasharray", d => d.expanded ? "none" : "5 3")
      .attr("filter", d => d.isRoot ? "url(#nodeGlow)" : null);

    // Percentage arc (background indicator)
    enter.filter(d => d.percentage).each(function(d) {
      const r = radius(d) + 3;
      const angle = (d.percentage / 100) * Math.PI * 2;
      const x1 = Math.sin(0) * r;
      const y1 = -Math.cos(0) * r;
      const x2 = Math.sin(angle) * r;
      const y2 = -Math.cos(angle) * r;
      const large = angle > Math.PI ? 1 : 0;
      d3.select(this).append("path")
        .attr("d", `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`)
        .attr("fill", "none")
        .attr("stroke", d.color + "66")
        .attr("stroke-width", 2)
        .attr("stroke-linecap", "round");
    });

    // Label
    enter.each(function(d) {
      const sel = d3.select(this);
      const words = d.label.split(/\s+/);
      const fs = d.isRoot ? 12 : d.depth === 1 ? 10 : 9;

      const text = sel.append("text")
        .attr("text-anchor", "middle")
        .attr("fill", d.isRoot ? PALETTE.bright : d.color)
        .attr("font-family", "'DM Mono', 'Courier New', monospace")
        .attr("font-size", `${fs}px`)
        .attr("font-weight", d.isRoot ? 600 : 400)
        .attr("pointer-events", "none")
        .attr("opacity", 0.9);

      if (words.length === 1) {
        text.append("tspan").attr("x", 0).attr("dy", "0.35em").text(words[0]);
      } else {
        const mid = Math.ceil(words.length / 2);
        text.append("tspan").attr("x", 0).attr("dy", "-0.3em").text(words.slice(0, mid).join(" "));
        text.append("tspan").attr("x", 0).attr("dy", "1.2em").text(words.slice(mid).join(" "));
      }
    });

    // Percentage text below
    enter.filter(d => d.percentage)
      .append("text")
      .text(d => `${d.percentage}%`)
      .attr("text-anchor", "middle")
      .attr("dy", d => radius(d) + 20)
      .attr("fill", d => d.color + "66")
      .attr("font-family", "'DM Mono', monospace")
      .attr("font-size", "8px")
      .attr("pointer-events", "none");

    // Animate in
    enter.transition().duration(600)
      .attr("opacity", 1);

    // Drag
    const drag = d3.drag()
      .on("start", (e, d) => {
        if (!e.active) simRef.current.alphaTarget(0.1).restart();
        d.fx = d.x; d.fy = d.y;
      })
      .on("drag", (e, d) => { d.fx = e.x; d.fy = e.y; })
      .on("end", (e, d) => {
        if (!e.active) simRef.current.alphaTarget(0);
        d.fx = null; d.fy = null;
      });
    enter.call(drag);

    // Click = select, dblclick = unremix
    enter.on("click", (e, d) => {
      e.stopPropagation();
      setSelected(d);
    });

    enter.on("dblclick", (e, d) => {
      e.stopPropagation();
      e.preventDefault();
      if (d.expanded) return;
      onDblClick(d);
    });

    enter.on("mouseenter", function(e, d) {
      d3.select(this).select(".core")
        .transition().duration(200)
        .attr("fill", d.color + "30")
        .attr("stroke", d.color)
        .attr("stroke-width", d.isRoot ? 3 : 2);
    });

    enter.on("mouseleave", function(e, d) {
      d3.select(this).select(".core")
        .transition().duration(200)
        .attr("fill", d.expanded ? d.color + "20" : d.color + "12")
        .attr("stroke", d.color + (d.expanded ? "bb" : "88"))
        .attr("stroke-width", d.isRoot ? 2 : 1.3);
    });

    // Background click deselects
    d3.select(svgRef.current).on("click", () => setSelected(null));

    // Update sim
    simRef.current.nodes(nodes);
    simRef.current.force("link").links(links);
    simRef.current.alpha(0.4).restart();

    setStats({ nodes: nodes.length, depth: maxDepth.current });
  }, []);

  // ── API Call ──
  const unremixNode = useCallback(async (parentNode) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          system: SYSTEM_PROMPT,
          messages: [{
            role: "user",
            content: `Unremix this: "${parentNode.label}${parentNode.from ? " (" + parentNode.from + ")" : ""}"`
          }],
        }),
      });
      const data = await res.json();
      const text = data.content.map(i => i.text || "").filter(Boolean).join("");
      const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());

      const d = (parentNode.depth || 0) + 1;
      if (d > maxDepth.current) maxDepth.current = d;
      parentNode.expanded = true;
      parentNode.verdict = parsed.verdict;

      const newNodes = parsed.fragments.map((f, i) => ({
        id: id(), label: f.label, from: f.from,
        percentage: f.percentage, thread: f.thread,
        depth: d, color: accentFor(d, i),
        expanded: false, isRoot: false,
        x: parentNode.x + (Math.random() - 0.5) * 80,
        y: parentNode.y + (Math.random() - 0.5) * 80,
      }));

      const newLinks = newNodes.map(n => ({ source: parentNode.id, target: n.id }));
      nodesRef.current = [...nodesRef.current, ...newNodes];
      linksRef.current = [...linksRef.current, ...newLinks];
      setSelected(parentNode);
      render(unremixNode);
    } catch (err) {
      console.error(err);
      setError("Unremix failed — try again");
    }
    setLoading(false);
  }, [render]);

  // ── Start ──
  const handleSubmit = useCallback(() => {
    if (!input.trim() || loading) return;
    const label = input.trim();
    setInput("");
    setError(null);
    setSelected(null);

    if (!started) {
      setStarted(true);
      setLandingVisible(false);
      setTimeout(() => {
        const { w, h } = initGraph();
        idCtr.current = 0;
        maxDepth.current = 0;
        nodesRef.current = [];
        linksRef.current = [];
        const root = {
          id: id(), label, from: null, percentage: null,
          thread: null, depth: 0, color: PALETTE.red,
          expanded: false, isRoot: true, x: w / 2, y: h / 2,
        };
        nodesRef.current = [root];
        render(unremixNode);
        unremixNode(root);
      }, 80);
    } else {
      const el = svgRef.current?.parentElement;
      const w = el?.clientWidth || 800;
      const h = el?.clientHeight || 600;
      idCtr.current = 0;
      maxDepth.current = 0;
      nodesRef.current = [];
      linksRef.current = [];
      if (gRef.current) {
        gRef.current.select(".links").selectAll("*").remove();
        gRef.current.select(".nodes").selectAll("*").remove();
      }
      const root = {
        id: id(), label, from: null, percentage: null,
        thread: null, depth: 0, color: PALETTE.red,
        expanded: false, isRoot: true, x: w / 2, y: h / 2,
      };
      nodesRef.current = [root];
      render(unremixNode);
      unremixNode(root);
      if (zoomRef.current) {
        d3.select(svgRef.current).transition().duration(600)
          .call(zoomRef.current.transform, d3.zoomIdentity);
      }
    }
  }, [input, loading, started, initGraph, render, unremixNode]);

  // ── Keyboard ──
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // ── Landing Page ──
  if (!started) {
    return (
      <div style={{
        minHeight: "100vh", background: PALETTE.bg,
        fontFamily: "'DM Mono', 'Courier New', monospace",
        display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center",
        position: "relative", overflow: "hidden", color: PALETTE.text,
      }}>
        <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&family=Instrument+Serif&display=swap" rel="stylesheet" />
        <ParticleCanvas />

        {/* Radial gradient atmosphere */}
        <div style={{
          position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none",
          background: `radial-gradient(ellipse at 50% 40%, ${PALETTE.red}08 0%, transparent 60%)`,
        }} />

        {/* Grain */}
        <div style={{
          position: "absolute", inset: 0, zIndex: 2, pointerEvents: "none", opacity: 0.35,
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 512 512' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.08'/%3E%3C/svg%3E")`,
        }} />

        <div style={{ position: "relative", zIndex: 3, textAlign: "center", maxWidth: 600, padding: "0 24px" }}>
          {/* Title */}
          <div style={{
            fontSize: "clamp(11px, 2vw, 13px)", letterSpacing: "8px",
            color: PALETTE.dim, textTransform: "uppercase", marginBottom: 16,
          }}>
            Anti-Entropy Machine
          </div>

          <h1 style={{
            fontFamily: "'Instrument Serif', Georgia, serif",
            fontSize: "clamp(52px, 10vw, 96px)",
            fontWeight: 400, lineHeight: 0.95, margin: 0, color: PALETTE.bright,
            marginBottom: 12,
          }}>
            The <span style={{ color: PALETTE.red, fontStyle: "italic" }}>Un</span>remixer
          </h1>

          <p style={{
            fontSize: "13px", color: PALETTE.mid, lineHeight: 1.7,
            maxWidth: 420, margin: "0 auto 48px",
            letterSpacing: "0.5px",
          }}>
            Feed it anything anyone ever called "original."<br />
            Watch it come apart into everything that came before.
          </p>

          {/* Input */}
          <div style={{
            display: "flex", width: "100%", maxWidth: 480,
            margin: "0 auto",
            border: `1px solid ${PALETTE.line}`,
            background: PALETTE.surface,
            transition: "border-color 0.3s",
          }}>
            <input
              type="text" value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleSubmit()}
              placeholder="a song, a film, an idea..."
              autoFocus
              style={{
                flex: 1, padding: "18px 20px", background: "transparent",
                border: "none", color: PALETTE.bright, fontSize: "15px",
                fontFamily: "'DM Mono', monospace", outline: "none",
                letterSpacing: "0.5px",
              }}
            />
            <button onClick={handleSubmit} style={{
              padding: "18px 32px", background: PALETTE.red,
              border: "none", color: PALETTE.bg, fontSize: "11px",
              fontFamily: "'DM Mono', monospace", fontWeight: 500,
              letterSpacing: "4px", textTransform: "uppercase",
              cursor: "pointer", transition: "background 0.2s",
            }}
              onMouseEnter={e => e.target.style.background = PALETTE.redGlow}
              onMouseLeave={e => e.target.style.background = PALETTE.red}
            >Unremix</button>
          </div>

          {/* Examples */}
          <div style={{
            marginTop: 36, display: "flex", gap: 8,
            flexWrap: "wrap", justifyContent: "center",
          }}>
            {["Bohemian Rhapsody", "The iPhone", "Star Wars", "Bitcoin", "Cubism", "Hip Hop", "The Odyssey", "Minecraft"].map(ex => (
              <button key={ex} onClick={() => setInput(ex)} style={{
                background: "transparent", border: `1px solid ${PALETTE.line}`,
                color: PALETTE.dim, padding: "7px 16px", cursor: "pointer",
                fontFamily: "'DM Mono', monospace", fontSize: "11px",
                transition: "all 0.25s", letterSpacing: "0.5px",
              }}
                onMouseEnter={e => { e.target.style.borderColor = PALETTE.red; e.target.style.color = PALETTE.text; }}
                onMouseLeave={e => { e.target.style.borderColor = PALETTE.line; e.target.style.color = PALETTE.dim; }}
              >{ex}</button>
            ))}
          </div>

          <p style={{
            marginTop: 64, fontSize: "10px", color: PALETTE.dim + "88",
            letterSpacing: "5px", textTransform: "uppercase",
          }}>
            Double-click any node to keep unremixing
          </p>
        </div>
      </div>
    );
  }

  // ── Graph View ──
  const children = selected
    ? nodesRef.current.filter(n =>
        linksRef.current.some(l =>
          (l.source.id || l.source) === selected.id && (l.target.id || l.target) === n.id
        )
      )
    : [];

  return (
    <div style={{
      height: "100vh", width: "100vw", background: PALETTE.bg,
      fontFamily: "'DM Mono', 'Courier New', monospace",
      position: "relative", overflow: "hidden",
    }}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&family=Instrument+Serif&display=swap" rel="stylesheet" />
      <ParticleCanvas />

      {/* Grain */}
      <div style={{
        position: "fixed", inset: 0, zIndex: 1, pointerEvents: "none", opacity: 0.3,
        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 512 512' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.08'/%3E%3C/svg%3E")`,
      }} />

      {/* Top bar */}
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0, zIndex: 10,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "16px 24px",
        background: `linear-gradient(to bottom, ${PALETTE.bg} 0%, ${PALETTE.bg}dd 60%, transparent 100%)`,
      }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
          <span style={{
            fontFamily: "'Instrument Serif', serif",
            fontSize: "20px", color: PALETTE.bright, fontWeight: 400,
          }}>
            <span style={{ color: PALETTE.red, fontStyle: "italic" }}>Un</span>remixer
          </span>
          <span style={{
            fontSize: "10px", color: PALETTE.dim, letterSpacing: "2px",
          }}>
            {stats.nodes} nodes · depth {stats.depth}
          </span>
        </div>
        <div style={{ display: "flex", gap: 0 }}>
          <input type="text" value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSubmit()}
            placeholder="Unremix something new..."
            style={{
              padding: "10px 16px", background: PALETTE.surface,
              border: `1px solid ${PALETTE.line}`, borderRight: "none",
              color: PALETTE.bright, fontSize: "12px",
              fontFamily: "'DM Mono', monospace", outline: "none", width: 220,
            }}
          />
          <button onClick={handleSubmit} style={{
            padding: "10px 20px", background: PALETTE.red,
            border: `1px solid ${PALETTE.red}`, color: PALETTE.bg,
            fontSize: "10px", fontFamily: "'DM Mono', monospace",
            fontWeight: 500, letterSpacing: "3px", textTransform: "uppercase",
            cursor: "pointer",
          }}>Go</button>
        </div>
      </div>

      {/* SVG */}
      <div style={{ width: "100%", height: "100%", position: "relative", zIndex: 2 }}>
        <svg ref={svgRef} style={{ width: "100%", height: "100%", display: "block" }} />
      </div>

      {/* Detail Panel */}
      {selected && (
        <div style={{
          position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 15,
          background: `linear-gradient(to top, ${PALETTE.bg} 0%, ${PALETTE.bg}ee 70%, transparent 100%)`,
          padding: "60px 32px 28px",
          transition: "all 0.3s ease",
        }}>
          <div style={{ maxWidth: 720, margin: "0 auto" }}>
            {/* Header */}
            <div style={{ display: "flex", alignItems: "baseline", gap: 16, marginBottom: 8 }}>
              <span style={{
                fontFamily: "'Instrument Serif', serif",
                fontSize: "28px", color: PALETTE.bright, fontWeight: 400,
              }}>{selected.label}</span>
              {selected.percentage && (
                <span style={{ fontSize: "14px", color: selected.color, fontWeight: 500 }}>
                  {selected.percentage}%
                </span>
              )}
              {selected.from && (
                <span style={{ fontSize: "11px", color: PALETTE.dim, letterSpacing: "1px" }}>
                  ← {selected.from}
                </span>
              )}
            </div>

            {/* Verdict / Thread */}
            {(selected.verdict || selected.thread) && (
              <p style={{
                fontSize: "13px", color: PALETTE.mid, lineHeight: 1.6,
                margin: "0 0 16px", maxWidth: 560,
                borderLeft: `2px solid ${selected.color}44`,
                paddingLeft: 14,
              }}>
                {selected.verdict || selected.thread}
              </p>
            )}

            {/* Children fragments */}
            {children.length > 0 && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {children.map(c => (
                  <div key={c.id} style={{
                    padding: "8px 14px",
                    border: `1px solid ${c.color}33`,
                    background: c.color + "0a",
                    fontSize: "11px", color: c.color,
                    letterSpacing: "0.5px",
                    cursor: c.expanded ? "default" : "pointer",
                    transition: "all 0.2s",
                    opacity: c.expanded ? 0.5 : 1,
                  }}
                    onClick={() => !c.expanded && unremixNode(c)}
                    onMouseEnter={e => {
                      if (!c.expanded) e.currentTarget.style.background = c.color + "18";
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.background = c.color + "0a";
                    }}
                  >
                    {c.label} <span style={{ color: PALETTE.dim }}>{c.percentage}%</span>
                    {!c.expanded && <span style={{ color: PALETTE.dim, marginLeft: 8, fontSize: "9px" }}>UNREMIX →</span>}
                  </div>
                ))}
              </div>
            )}

            {!selected.expanded && !selected.isRoot && (
              <button
                onClick={() => unremixNode(selected)}
                disabled={loading}
                style={{
                  marginTop: 12, padding: "10px 24px",
                  background: "transparent", border: `1px solid ${selected.color}66`,
                  color: selected.color, fontSize: "11px",
                  fontFamily: "'DM Mono', monospace",
                  letterSpacing: "3px", textTransform: "uppercase",
                  cursor: loading ? "wait" : "pointer",
                  transition: "all 0.2s",
                }}
                onMouseEnter={e => {
                  e.target.style.background = selected.color + "15";
                  e.target.style.borderColor = selected.color;
                }}
                onMouseLeave={e => {
                  e.target.style.background = "transparent";
                  e.target.style.borderColor = selected.color + "66";
                }}
              >
                {loading ? "Unremixing..." : "Unremix this"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && !selected && (
        <div style={{
          position: "absolute", bottom: 28, left: "50%",
          transform: "translateX(-50%)", zIndex: 15,
          background: PALETTE.surface, border: `1px solid ${PALETTE.red}44`,
          padding: "12px 28px", fontSize: "11px", color: PALETTE.red,
          letterSpacing: "4px", textTransform: "uppercase",
          animation: "pulse 1.5s ease-in-out infinite",
        }}>
          Unremixing...
        </div>
      )}

      {error && (
        <div style={{
          position: "absolute", bottom: 28, left: "50%",
          transform: "translateX(-50%)", zIndex: 15,
          background: PALETTE.surface, border: `1px solid ${PALETTE.red}`,
          padding: "12px 28px", fontSize: "11px", color: PALETTE.red,
        }}>{error}</div>
      )}

      {/* Nothing is original */}
      {stats.depth >= 3 && !loading && !selected && (
        <div style={{
          position: "absolute", bottom: 28, left: "50%",
          transform: "translateX(-50%)", zIndex: 10,
          fontFamily: "'Instrument Serif', serif",
          fontSize: "14px", fontStyle: "italic",
          color: PALETTE.red,
          opacity: Math.min(0.8, (stats.depth - 2) * 0.2),
          textShadow: `0 0 30px ${PALETTE.red}33`,
          letterSpacing: "2px",
        }}>
          nothing is original
        </div>
      )}

      <style>{`
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.35} }
        @keyframes dash { to { stroke-dashoffset: -20; } }
        .link-line { animation: dash 2s linear infinite; }
        .ring-pulse {
          animation: ringPulse 3s ease-in-out infinite;
        }
        @keyframes ringPulse {
          0%,100% { opacity: 0.15; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(1.08); }
        }
      `}</style>
    </div>
  );
}
