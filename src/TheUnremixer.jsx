import { useState, useRef, useEffect, useCallback } from "react";
import * as d3 from "d3";
import { remixIdea, unremixIdea, validateClaudeApiKey } from "./unremixEngine";

const PALETTE = {
  bg: "#17191c",
  surface: "#1f2328",
  panel: "#232830",
  line: "#353b45",
  dim: "#727b88",
  mid: "#98a1ad",
  text: "#c5ccd5",
  bright: "#e7ecf2",
  accent: "#c8cfda",
  accentSoft: "#8f99a7",
};

const ACCENT_RINGS = [
  "#bfc7d2",
  "#b2bcc9",
  "#a7b1be",
  "#9ba6b5",
  "#909bab",
  "#8692a1",
  "#7c8998",
];

const SANS_STACK =
  "'iA Writer Quattro V', 'iA Writer Duo S', Inter, 'Helvetica Neue', Arial, sans-serif";

function getStoredKey() {
  try {
    return localStorage.getItem("unremixer_claude_api_key") || "";
  } catch {
    return "";
  }
}

function setStoredKey(value) {
  try {
    localStorage.setItem("unremixer_claude_api_key", value);
  } catch {
    // ignore storage write failures
  }
}

function clearStoredKey() {
  try {
    localStorage.removeItem("unremixer_claude_api_key");
  } catch {
    // ignore storage remove failures
  }
}

function accentFor(depth, index) {
  return ACCENT_RINGS[(depth * 3 + index) % ACCENT_RINGS.length];
}

function ParticleCanvas() {
  const canvasRef = useRef(null);
  const particles = useRef([]);
  const raf = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    let w = (canvas.width = window.innerWidth);
    let h = (canvas.height = window.innerHeight);

    particles.current = Array.from({ length: 44 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.25,
      r: Math.random() * 1.2 + 0.2,
      a: Math.random() * 0.16 + 0.02,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      particles.current.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = w;
        if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h;
        if (p.y > h) p.y = 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(216,223,232,${p.a})`;
        ctx.fill();
      });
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
  const [busyLabel, setBusyLabel] = useState("");
  const [started, setStarted] = useState(false);
  const [stats, setStats] = useState({ nodes: 0, depth: 0 });
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState(null);
  const [mode, setMode] = useState("unremix");
  const [analysisDepth, setAnalysisDepth] = useState("deep");
  const [remixSelection, setRemixSelection] = useState([]);
  const [remixDraft, setRemixDraft] = useState(null);
  const [apiKeyDraft, setApiKeyDraft] = useState(() =>
    typeof window === "undefined" ? "" : getStoredKey()
  );
  const [apiKey, setApiKey] = useState(() =>
    typeof window === "undefined" ? "" : getStoredKey()
  );
  const [apiStatus, setApiStatus] = useState(() =>
    typeof window !== "undefined" && getStoredKey()
      ? "Claude API enabled"
      : "Local heuristic mode"
  );
  const [pendingSeed, setPendingSeed] = useState(null);
  const [checkingKey, setCheckingKey] = useState(false);

  const id = () => `n${idCtr.current++}`;

  const radius = (d) => {
    if (d.isRoot) return 42;
    if (d.isRemix) return 36;
    if (d.depth === 1) return 28;
    return Math.max(16, 26 - d.depth * 2.4);
  };

  const initGraph = useCallback(() => {
    const el = svgRef.current?.parentElement;
    if (!el) return { w: 800, h: 600 };
    const w = el.clientWidth;
    const h = el.clientHeight;
    const svg = d3.select(svgRef.current).attr("width", w).attr("height", h);
    svg.selectAll("*").remove();
    if (simRef.current) simRef.current.stop();

    const g = svg.append("g");
    gRef.current = g;
    g.append("g").attr("class", "links");
    g.append("g").attr("class", "nodes");

    const zoom = d3
      .zoom()
      .scaleExtent([0.1, 5])
      .on("zoom", (e) => g.attr("transform", e.transform));
    zoomRef.current = zoom;
    svg.call(zoom);
    svg.on("dblclick.zoom", null);

    simRef.current = d3
      .forceSimulation()
      .force(
        "link",
        d3
          .forceLink()
          .id((d) => d.id)
          .distance((d) => 110 + (d.source.depth || 0) * 28)
          .strength(0.34)
      )
      .force("charge", d3.forceManyBody().strength(-500).distanceMax(760))
      .force("center", d3.forceCenter(w / 2, h / 2).strength(0.03))
      .force("collision", d3.forceCollide().radius((d) => radius(d) + 18))
      .alphaDecay(0.02)
      .on("tick", () => {
        g.select(".links")
          .selectAll(".link-line")
          .attr("x1", (d) => d.source.x)
          .attr("y1", (d) => d.source.y)
          .attr("x2", (d) => d.target.x)
          .attr("y2", (d) => d.target.y);
        g.select(".nodes")
          .selectAll(".node-g")
          .attr("transform", (d) => `translate(${d.x},${d.y})`);
      });
    return { w, h };
  }, []);

  const toggleForRemix = useCallback((node) => {
    setRemixSelection((prev) => {
      const exists = prev.some((n) => n.id === node.id);
      if (exists) return prev.filter((n) => n.id !== node.id);
      return [...prev, node];
    });
  }, []);

  const persistApiKey = useCallback(async () => {
    const trimmed = apiKeyDraft.trim();
    if (trimmed && !trimmed.startsWith("sk-ant-")) {
      setError("Invalid Claude key format. Expected key starting with sk-ant-");
      return;
    }
    if (!trimmed) {
      setApiKey("");
      clearStoredKey();
      setApiStatus("Local heuristic mode");
      setError(null);
      return;
    }
    setCheckingKey(true);
    setApiStatus("Verifying Claude key...");
    try {
      await validateClaudeApiKey(trimmed);
      setApiKey(trimmed);
      setStoredKey(trimmed);
      setApiStatus("Claude API enabled");
      setError(null);
    } catch (err) {
      setApiKey("");
      clearStoredKey();
      setApiStatus("Claude unavailable (using local mode)");
      setError(String(err?.message || "Could not verify Claude key."));
    } finally {
      setCheckingKey(false);
    }
  }, [apiKeyDraft]);

  const render = useCallback(
    (onDblClick) => {
      const g = gRef.current;
      if (!g) return;
      const nodes = nodesRef.current;
      const links = linksRef.current;

      const linkSel = g
        .select(".links")
        .selectAll(".link-line")
        .data(links, (d) => `${d.source.id || d.source}-${d.target.id || d.target}`);
      linkSel.exit().remove();
      linkSel
        .enter()
        .append("line")
        .attr("class", "link-line")
        .attr("stroke", (d) => {
          const target = nodes.find((n) => n.id === (d.target.id || d.target));
          return target ? `${target.color}55` : PALETTE.line;
        })
        .attr("stroke-width", 1)
        .attr("opacity", 0.8);

      const nodeSel = g.select(".nodes").selectAll(".node-g").data(nodes, (d) => d.id);
      nodeSel.exit().remove();

      nodeSel.select(".core").attr("stroke-width", (d) => {
        if (remixSelection.some((n) => n.id === d.id)) return 3;
        return d.isRoot ? 2 : 1.3;
      });

      const enter = nodeSel
        .enter()
        .append("g")
        .attr("class", "node-g")
        .style("cursor", "pointer");

      enter
        .append("circle")
        .attr("r", (d) => radius(d) + 8)
        .attr("fill", "none")
        .attr("stroke", (d) => `${d.color}33`)
        .attr("stroke-width", 0.9);

      enter
        .append("circle")
        .attr("class", "core")
        .attr("r", (d) => radius(d))
        .attr("fill", PALETTE.surface)
        .attr("stroke", (d) => `${d.color}cc`)
        .attr("stroke-width", (d) => (d.isRoot ? 2 : 1.3))
        .attr("stroke-dasharray", (d) => (d.expanded ? "none" : "4 3"));

      enter.each(function addLabel(d) {
        const sel = d3.select(this);
        const words = d.label.split(/\s+/);
        const fs = d.isRoot ? 12 : d.depth === 1 ? 10 : 9;
        const text = sel
          .append("text")
          .attr("text-anchor", "middle")
          .attr("fill", d.isRoot ? PALETTE.bright : d.color)
          .attr("font-family", SANS_STACK)
          .attr("font-size", `${fs}px`)
          .attr("font-weight", d.isRoot ? 600 : 500)
          .attr("pointer-events", "none");
        if (words.length === 1) {
          text.append("tspan").attr("x", 0).attr("dy", "0.35em").text(words[0]);
        } else {
          const mid = Math.ceil(words.length / 2);
          text.append("tspan").attr("x", 0).attr("dy", "-0.3em").text(words.slice(0, mid).join(" "));
          text.append("tspan").attr("x", 0).attr("dy", "1.2em").text(words.slice(mid).join(" "));
        }
      });

      enter
        .append("text")
        .text((d) => (d.percentage ? `${d.percentage}%` : d.isRemix ? "new blend" : ""))
        .attr("text-anchor", "middle")
        .attr("dy", (d) => radius(d) + 20)
        .attr("fill", PALETTE.dim)
        .attr("font-family", SANS_STACK)
        .attr("font-size", "8px")
        .attr("pointer-events", "none");

      const drag = d3
        .drag()
        .on("start", (e, d) => {
          if (!e.active) simRef.current.alphaTarget(0.1).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on("drag", (e, d) => {
          d.fx = e.x;
          d.fy = e.y;
        })
        .on("end", (e, d) => {
          if (!e.active) simRef.current.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        });
      enter.call(drag);

      const allNodes = enter.merge(nodeSel);
      allNodes.on("click", (e, d) => {
        e.stopPropagation();
        setSelected(d);
        if (mode === "remix" && !d.isRoot) toggleForRemix(d);
      });
      allNodes.on("dblclick", (e, d) => {
        e.stopPropagation();
        if (mode === "unremix" && !d.expanded) onDblClick(d);
      });

      d3.select(svgRef.current).on("click", () => setSelected(null));
      simRef.current.nodes(nodes);
      simRef.current.force("link").links(links);
      simRef.current.alpha(0.4).restart();
      setStats({ nodes: nodes.length, depth: maxDepth.current });
    },
    [mode, remixSelection, toggleForRemix]
  );

  const unremixNode = useCallback(
    async (parentNode) => {
      setLoading(true);
      setBusyLabel("Unremixing...");
      setError(null);
      try {
        const parsed = await unremixIdea(
          parentNode.label,
          parentNode.depth || 0,
          apiKey,
          analysisDepth
        );
        setApiStatus(parsed.source === "claude" ? "Claude API enabled" : "Local heuristic mode");
        if (parsed.warning) {
          setError(parsed.error ? `${parsed.warning} ${parsed.error}` : parsed.warning);
        }
        const depth = (parentNode.depth || 0) + 1;
        if (depth > maxDepth.current) maxDepth.current = depth;
        parentNode.expanded = true;
        parentNode.verdict = parsed.verdict;

        const newNodes = parsed.fragments.map((f, i) => ({
          id: id(),
          label: f.label,
          from: f.from,
          percentage: f.percentage,
          thread: f.thread,
          depth,
          color: accentFor(depth, i),
          expanded: false,
          isRoot: false,
          x: parentNode.x + (Math.random() - 0.5) * 80,
          y: parentNode.y + (Math.random() - 0.5) * 80,
        }));
        const newLinks = newNodes.map((n) => ({ source: parentNode.id, target: n.id }));
        nodesRef.current = [...nodesRef.current, ...newNodes];
        linksRef.current = [...linksRef.current, ...newLinks];
        setSelected(parentNode);
        render(unremixNode);
      } catch {
        setError("Unremix failed — try again");
      } finally {
        setLoading(false);
        setBusyLabel("");
      }
    },
    [analysisDepth, apiKey, render]
  );

  const createRoot = useCallback(
    (label) => {
      const el = svgRef.current?.parentElement;
      const w = el?.clientWidth || 800;
      const h = el?.clientHeight || 600;
      idCtr.current = 0;
      maxDepth.current = 0;
      nodesRef.current = [];
      linksRef.current = [];
      setRemixSelection([]);
      setRemixDraft(null);
      const root = {
        id: id(),
        label,
        from: null,
        percentage: null,
        thread: null,
        depth: 0,
        color: PALETTE.accent,
        expanded: false,
        isRoot: true,
        x: w / 2,
        y: h / 2,
      };
      nodesRef.current = [root];
      render(unremixNode);
      return root;
    },
    [render, unremixNode]
  );

  const handleSubmit = useCallback(() => {
    if (!input.trim() || loading) return;
    const label = input.trim();
    setInput("");
    setError(null);
    setSelected(null);
    if (!started) {
      setStarted(true);
      setPendingSeed(label);
      return;
    }
    createRoot(label);
    if (zoomRef.current) {
      d3.select(svgRef.current)
        .transition()
        .duration(480)
        .call(zoomRef.current.transform, d3.zoomIdentity);
    }
    unremixNode(nodesRef.current[0]);
  }, [createRoot, input, loading, started, unremixNode]);

  const commitRemix = useCallback(async () => {
    if (remixSelection.length < 2 || !nodesRef.current.length) return;
    setLoading(true);
    setBusyLabel("Composing remix...");
    const draft = await remixIdea(
      remixSelection,
      apiKey,
      nodesRef.current[0]?.label || "",
      analysisDepth
    );
    setRemixDraft(draft);
    const root = nodesRef.current[0];
    const remixNode = {
      id: id(),
      label: draft.label.startsWith("Remix:") ? draft.label : `Remix: ${draft.label}`,
      from: "User-selected graph ingredients",
      percentage: null,
      thread: `${draft.thesis} ${draft.manifesto}`,
      depth: 1,
      color: PALETTE.accent,
      expanded: true,
      isRoot: false,
      isRemix: true,
      x: root.x + (Math.random() - 0.5) * 200,
      y: root.y + (Math.random() - 0.5) * 200,
    };
    nodesRef.current = [...nodesRef.current, remixNode];
    linksRef.current = [
      ...linksRef.current,
      ...remixSelection.map((n) => ({ source: n.id, target: remixNode.id })),
    ];
    render(unremixNode);
    setLoading(false);
    setBusyLabel("");
  }, [analysisDepth, apiKey, remixSelection, render, unremixNode]);

  useEffect(() => {
    const handler = (e) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (!started || !pendingSeed || !svgRef.current) return;
    initGraph();
    const root = createRoot(pendingSeed);
    setPendingSeed(null);
    unremixNode(root);
  }, [createRoot, initGraph, pendingSeed, started, unremixNode]);

  useEffect(() => {
    if (started && gRef.current) render(unremixNode);
  }, [mode, remixSelection, render, started, unremixNode]);

  useEffect(
    () => () => {
      if (simRef.current) simRef.current.stop();
    },
    []
  );

  if (!started) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: PALETTE.bg,
          fontFamily: SANS_STACK,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          overflow: "hidden",
          color: PALETTE.text,
        }}
      >
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
        <ParticleCanvas />
        <div style={{ position: "relative", zIndex: 3, textAlign: "center", maxWidth: 660, padding: "0 24px" }}>
          <div style={{ fontSize: "12px", letterSpacing: "0.12em", color: PALETTE.dim, marginBottom: 16 }}>
            Reverse Entropy Playground
          </div>
          <h1 style={{ fontSize: "clamp(42px, 8vw, 74px)", fontWeight: 600, margin: 0, color: PALETTE.bright }}>
            The <span style={{ color: PALETTE.accent }}>Un</span>remixer
          </h1>
          <p style={{ fontSize: "14px", color: PALETTE.mid, lineHeight: 1.7, maxWidth: 520, margin: "18px auto 38px" }}>
            Nothing is original. Everything is remix. Unremix an idea into lineage, then switch to remix mode and synthesize a new concept with intentional inheritance.
          </p>
          <div style={{ display: "inline-flex", gap: 8, marginBottom: 18 }}>
            {["standard", "deep", "profound"].map((level) => (
              <button
                key={level}
                onClick={() => setAnalysisDepth(level)}
                style={{
                  padding: "8px 10px",
                  border: `1px solid ${
                    analysisDepth === level ? PALETTE.accentSoft : PALETTE.line
                  }`,
                  background: analysisDepth === level ? `${PALETTE.accentSoft}22` : PALETTE.surface,
                  color: analysisDepth === level ? PALETTE.bright : PALETTE.mid,
                  fontSize: "10px",
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  cursor: "pointer",
                  fontFamily: SANS_STACK,
                }}
              >
                {level}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", maxWidth: 540, margin: "0 auto", border: `1px solid ${PALETTE.line}`, background: PALETTE.surface }}>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
              placeholder="a song, product, movement, idea..."
              autoFocus
              style={{ flex: 1, padding: "18px 20px", background: "transparent", border: "none", color: PALETTE.bright, fontSize: "15px", outline: "none", fontFamily: SANS_STACK }}
            />
            <button
              onClick={handleSubmit}
              style={{
                padding: "18px 28px",
                border: "none",
                borderLeft: `1px solid ${PALETTE.line}`,
                background: PALETTE.panel,
                color: PALETTE.bright,
                fontSize: "11px",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                cursor: "pointer",
                fontFamily: SANS_STACK,
              }}
            >
              Enter
            </button>
          </div>

          <div style={{ margin: "14px auto 0", maxWidth: 540, border: `1px solid ${PALETTE.line}`, background: PALETTE.panel, padding: 10, display: "flex", gap: 8 }}>
            <input
              type="password"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && persistApiKey()}
              placeholder="Claude API key (sk-ant-...)"
              style={{ flex: 1, padding: "10px 12px", background: PALETTE.bg, border: `1px solid ${PALETTE.line}`, color: PALETTE.bright, fontSize: "12px", outline: "none", fontFamily: SANS_STACK }}
            />
            <button
              onClick={persistApiKey}
              disabled={checkingKey}
              style={{
                padding: "10px 14px",
                background: "transparent",
                border: `1px solid ${PALETTE.line}`,
                color: PALETTE.mid,
                fontSize: "10px",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                cursor: checkingKey ? "wait" : "pointer",
                fontFamily: SANS_STACK,
              }}
            >
              {checkingKey ? "Checking..." : "Save Key"}
            </button>
          </div>
          <p style={{ margin: "8px 0 0", fontSize: "10px", color: PALETTE.dim }}>{apiStatus}</p>
        </div>
      </div>
    );
  }

  const children = selected
    ? nodesRef.current.filter((n) =>
        linksRef.current.some(
          (l) => (l.source.id || l.source) === selected.id && (l.target.id || l.target) === n.id
        )
      )
    : [];

  return (
    <div style={{ height: "100vh", width: "100vw", background: PALETTE.bg, fontFamily: SANS_STACK, position: "relative" }}>
      <link
        href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap"
        rel="stylesheet"
      />
      <ParticleCanvas />

      <div style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 10, display: "flex", justifyContent: "space-between", padding: "16px 24px", borderBottom: `1px solid ${PALETTE.line}`, background: `${PALETTE.bg}f2`, backdropFilter: "blur(6px)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: "22px", color: PALETTE.bright, fontWeight: 600 }}>
            <span style={{ color: PALETTE.accent }}>Un</span>remixer
          </span>
          <span style={{ fontSize: "10px", color: PALETTE.dim, letterSpacing: "0.08em" }}>
            {stats.nodes} nodes · depth {stats.depth}
          </span>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={() => setMode("unremix")}
            style={{
              border: `1px solid ${mode === "unremix" ? PALETTE.accentSoft : PALETTE.line}`,
              background: mode === "unremix" ? `${PALETTE.accentSoft}22` : PALETTE.surface,
              color: mode === "unremix" ? PALETTE.bright : PALETTE.mid,
              padding: "8px 12px",
              fontSize: "10px",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              cursor: "pointer",
              fontFamily: SANS_STACK,
            }}
          >
            Unremix
          </button>
          <button
            onClick={() => setMode("remix")}
            style={{
              border: `1px solid ${mode === "remix" ? PALETTE.accent : PALETTE.line}`,
              background: mode === "remix" ? `${PALETTE.accent}22` : PALETTE.surface,
              color: mode === "remix" ? PALETTE.bright : PALETTE.mid,
              padding: "8px 12px",
              fontSize: "10px",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              cursor: "pointer",
              fontFamily: SANS_STACK,
            }}
          >
            Remix
          </button>
          <div style={{ display: "flex", gap: 6 }}>
            {["standard", "deep", "profound"].map((level) => (
              <button
                key={level}
                onClick={() => setAnalysisDepth(level)}
                style={{
                  border: `1px solid ${
                    analysisDepth === level ? PALETTE.accentSoft : PALETTE.line
                  }`,
                  background: analysisDepth === level ? `${PALETTE.accentSoft}22` : PALETTE.surface,
                  color: analysisDepth === level ? PALETTE.bright : PALETTE.mid,
                  padding: "8px 10px",
                  fontSize: "9px",
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  cursor: "pointer",
                  fontFamily: SANS_STACK,
                }}
              >
                {level}
              </button>
            ))}
          </div>
          <span style={{ alignSelf: "center", border: `1px solid ${apiKey ? `${PALETTE.accentSoft}66` : PALETTE.line}`, color: apiKey ? PALETTE.accent : PALETTE.dim, background: PALETTE.surface, padding: "7px 10px", fontSize: "9px", letterSpacing: "0.08em", textTransform: "uppercase", whiteSpace: "nowrap" }}>
            {apiStatus}
          </span>
          <input
            type="password"
            value={apiKeyDraft}
            onChange={(e) => setApiKeyDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && persistApiKey()}
            placeholder="Claude key"
            style={{ padding: "10px 12px", background: PALETTE.surface, border: `1px solid ${PALETTE.line}`, color: PALETTE.bright, fontSize: "12px", width: 170, outline: "none", fontFamily: SANS_STACK }}
          />
          <button
            onClick={persistApiKey}
            disabled={checkingKey}
            style={{ padding: "10px 12px", background: "transparent", border: `1px solid ${PALETTE.line}`, color: PALETTE.mid, fontSize: "10px", letterSpacing: "0.08em", textTransform: "uppercase", cursor: checkingKey ? "wait" : "pointer", fontFamily: SANS_STACK }}
          >
            {checkingKey ? "..." : "Key"}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
            placeholder="new root..."
            style={{ padding: "10px 14px", background: PALETTE.surface, border: `1px solid ${PALETTE.line}`, color: PALETTE.bright, fontSize: "12px", width: 220, outline: "none", fontFamily: SANS_STACK }}
          />
          <button
            onClick={handleSubmit}
            style={{ padding: "10px 18px", background: PALETTE.panel, border: `1px solid ${PALETTE.line}`, color: PALETTE.bright, fontSize: "10px", letterSpacing: "0.08em", textTransform: "uppercase", cursor: "pointer", fontFamily: SANS_STACK }}
          >
            Seed
          </button>
        </div>
      </div>

      <div style={{ width: "100%", height: "100%", position: "relative", zIndex: 2 }}>
        <svg ref={svgRef} style={{ width: "100%", height: "100%", display: "block" }} />
      </div>

      {selected && (
        <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 12, background: `linear-gradient(to top, ${PALETTE.bg} 0%, ${PALETTE.bg}f0 75%, transparent 100%)`, padding: "42px 32px 22px", borderTop: `1px solid ${PALETTE.line}` }}>
          <div style={{ maxWidth: 760, margin: "0 auto" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 16, marginBottom: 8 }}>
              <span style={{ fontSize: "28px", color: PALETTE.bright, fontWeight: 600 }}>{selected.label}</span>
              {selected.percentage && <span style={{ fontSize: "14px", color: selected.color }}>{selected.percentage}%</span>}
              {selected.from && <span style={{ fontSize: "11px", color: PALETTE.dim }}>← {selected.from}</span>}
            </div>
            {(selected.verdict || selected.thread) && (
              <p style={{ fontSize: "13px", color: PALETTE.mid, lineHeight: 1.6, margin: "0 0 14px", maxWidth: 620 }}>
                {selected.verdict || selected.thread}
              </p>
            )}
            {children.length > 0 && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {children.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => (mode === "unremix" ? !c.expanded && unremixNode(c) : toggleForRemix(c))}
                    style={{ padding: "8px 12px", border: `1px solid ${PALETTE.line}`, background: PALETTE.panel, color: c.color, fontSize: "11px", cursor: "pointer", fontFamily: SANS_STACK }}
                  >
                    {c.label} <span style={{ color: PALETTE.dim }}>{c.percentage ?? "?"}%</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {mode === "remix" && (
        <div style={{ position: "absolute", top: 84, right: 20, zIndex: 15, width: 380, border: `1px solid ${PALETTE.line}`, background: `${PALETTE.panel}f0`, padding: "14px 14px 16px" }}>
          <div style={{ fontSize: "10px", letterSpacing: "0.08em", color: PALETTE.accent, textTransform: "uppercase", marginBottom: 8 }}>
            Remix Workspace
          </div>
          <p style={{ fontSize: "11px", color: PALETTE.mid, lineHeight: 1.5, margin: "0 0 10px" }}>
            Select ingredients from the graph, then generate a higher-quality remix concept with stronger copy.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, minHeight: 56 }}>
            {remixSelection.length === 0 ? (
              <span style={{ color: PALETTE.dim, fontSize: "11px" }}>No ingredients selected.</span>
            ) : (
              remixSelection.map((n) => (
                <span key={n.id} style={{ border: `1px solid ${PALETTE.line}`, color: n.color, padding: "5px 8px", fontSize: "10px" }}>
                  {n.label}
                </span>
              ))
            )}
          </div>
          <button
            disabled={remixSelection.length < 2 || loading}
            onClick={commitRemix}
            style={{
              marginTop: 12,
              width: "100%",
              padding: "10px 12px",
              border: `1px solid ${remixSelection.length < 2 || loading ? PALETTE.line : PALETTE.accentSoft}`,
              background: remixSelection.length < 2 || loading ? "transparent" : `${PALETTE.accentSoft}22`,
              color: remixSelection.length < 2 || loading ? PALETTE.dim : PALETTE.accent,
              fontSize: "10px",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              cursor: remixSelection.length < 2 ? "not-allowed" : "pointer",
              fontFamily: SANS_STACK,
            }}
          >
            {loading ? "Composing..." : "Create Remix"}
          </button>

          {remixDraft && (
            <div style={{ marginTop: 12, borderTop: `1px solid ${PALETTE.line}`, paddingTop: 12 }}>
              <div style={{ color: PALETTE.bright, fontSize: "13px", marginBottom: 4, fontWeight: 600 }}>{remixDraft.label}</div>
              <div style={{ color: PALETTE.mid, fontSize: "11px", marginBottom: 8 }}>{remixDraft.thesis}</div>
              <div style={{ color: PALETTE.text, fontSize: "11px", marginBottom: 8, lineHeight: 1.45 }}>{remixDraft.manifesto}</div>
              {remixDraft.friction && (
                <div style={{ color: PALETTE.mid, fontSize: "10px", marginBottom: 6, lineHeight: 1.4 }}>
                  {remixDraft.friction}
                </div>
              )}
              {remixDraft.execution && (
                <div style={{ color: PALETTE.mid, fontSize: "10px", marginBottom: 8, lineHeight: 1.4 }}>
                  {remixDraft.execution}
                </div>
              )}
              <div style={{ color: PALETTE.dim, fontSize: "10px", lineHeight: 1.45 }}>{remixDraft.recipe.join(" / ")}</div>
            </div>
          )}
        </div>
      )}

      {loading && (
        <div style={{ position: "absolute", bottom: 26, left: "50%", transform: "translateX(-50%)", zIndex: 20, border: `1px solid ${PALETTE.line}`, background: PALETTE.panel, padding: "10px 20px", fontSize: "10px", color: PALETTE.bright, letterSpacing: "0.08em", textTransform: "uppercase" }}>
          {busyLabel || "Working..."}
        </div>
      )}
      {error && (
        <div style={{ position: "absolute", bottom: 26, left: "50%", transform: "translateX(-50%)", zIndex: 20, border: `1px solid ${PALETTE.line}`, background: PALETTE.panel, padding: "10px 20px", fontSize: "10px", color: PALETTE.mid }}>
          {error}
        </div>
      )}
    </div>
  );
}
