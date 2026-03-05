const INFLUENCE_BANK = [
  {
    label: "Bauhaus Minimalism",
    from: "Walter Gropius and Bauhaus design principles",
    thread: "Its stripped geometry mirrors Bauhaus reduction: remove ornament, keep structure.",
  },
  {
    label: "Motown Hooks",
    from: "Holland-Dozier-Holland songwriting architecture",
    thread: "The phrasing follows Motown's call-and-response hook mechanics.",
  },
  {
    label: "Mythic Hero Arc",
    from: "Joseph Campbell's monomyth synthesis",
    thread: "The progression tracks a classic departure-initiation-return narrative.",
  },
  {
    label: "Dada Disruption",
    from: "Zurich Dada anti-logic performance culture",
    thread: "Its deliberate rule-breaking echoes Dada's sabotage of aesthetic certainty.",
  },
  {
    label: "Blues Harmonics",
    from: "Delta blues turnarounds and blue-note phrasing",
    thread: "The emotional cadence borrows blues tension-and-release contouring.",
  },
  {
    label: "Cyberpunk Texture",
    from: "1980s Japanese futurist visual language",
    thread: "Neon grime and high-low contrast map directly to cyberpunk worldbuilding.",
  },
  {
    label: "Afrofuturist Lens",
    from: "Sun Ra to Octavia Butler cultural lineage",
    thread: "It reframes technology through liberation narratives rooted in Afrofuturist thought.",
  },
  {
    label: "Renaissance Depth",
    from: "Brunelleschi perspective and chiaroscuro adoption",
    thread: "The composition stages attention using Renaissance depth cues.",
  },
  {
    label: "Postmodern Irony",
    from: "Late 20th century metafiction and media critique",
    thread: "Self-reference functions as postmodern framing, not just style.",
  },
  {
    label: "Griot Oral Pattern",
    from: "West African oral storytelling cadence",
    thread: "Repetition and variation mirror oral memory scaffolding techniques.",
  },
];

const UNREMIX_SYSTEM_PROMPT = `You are The Unremixer, an editorial reverse-entropy engine.
Thesis: nothing is original; every artifact is assembled lineage.

Output ONLY strict JSON:
{
  "verdict": "8-20 words, sharp and memorable",
  "fragments": [
    {
      "label": "2-4 words max",
      "from": "specific origin: person/work/movement/technique/era",
      "percentage": number,
      "thread": "one sentence that explains the concrete transmission mechanism"
    }
  ]
}

Rules:
- 4-6 fragments exactly.
- Percentages between 8 and 30, summing to 75-95.
- Be specific and historically grounded; avoid vague categories.
- Make each thread feel like a reveal, not a generic description.
- Keep tone provocative but defensible.
- Never output markdown or prose outside JSON.`;

const REMIX_SYSTEM_PROMPT = `You are The Remixer, a creative director for intentional recombination.
Given source fragments, write a coherent new concept that openly cites its ingredients.

Output ONLY strict JSON:
{
  "label": "2-6 words, title case",
  "thesis": "one clear sentence describing what this remix becomes",
  "manifesto": "2-3 short sentences, crisp and high-quality copy",
  "recipe": ["ingredient line 1", "ingredient line 2"]
}

Rules:
- Keep language concrete and design-forward.
- Avoid cliches and buzzwords.
- The concept must feel buildable, not abstract poetry.
- Recipe lines should mention exactly how each ingredient is transformed.
- Never output markdown or prose outside JSON.`;

const DEPTH_INTENSITY = {
  standard: {
    fragmentCount: "4-6",
    threadRule: "One sentence per fragment.",
    unremixDirective:
      "Give clear, specific influences with concrete transmission details. Keep it compact.",
    remixDirective:
      "Produce crisp copy and a practical concept with clear transformation steps.",
  },
  deep: {
    fragmentCount: "6",
    threadRule: "Two sentences per fragment. Include mechanism and historical predecessor.",
    unremixDirective:
      "Push one layer deeper into lineage and identify how form, method, or narrative was inherited.",
    remixDirective:
      "Write richer copy with a stronger conceptual spine, tension, and practical execution shape.",
  },
  profound: {
    fragmentCount: "6",
    threadRule:
      "Two compact sentences per fragment. Include predecessor-of-predecessor and exact carry-over.",
    unremixDirective:
      "Go aggressively historical where plausible, naming older roots and specific transmission pathways.",
    remixDirective:
      "Deliver a high-concept but buildable proposal with manifesto quality writing and execution clarity.",
  },
};

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const CLAUDE_MODELS = ["claude-sonnet-4-20250514", "claude-3-5-sonnet-latest"];

function hash(input) {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h << 5) - h + input.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

function pickDeterministic(base, count) {
  const seed = hash(base);
  const used = new Set();
  const out = [];
  let cursor = seed % INFLUENCE_BANK.length;
  while (out.length < count && used.size < INFLUENCE_BANK.length) {
    used.add(cursor);
    out.push(INFLUENCE_BANK[cursor]);
    cursor = (cursor + ((seed % 7) + 3)) % INFLUENCE_BANK.length;
  }
  return out;
}

function toJson(text) {
  const cleaned = text.replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("Claude returned non-JSON content.");
  }
}

function normalizeFragments(fragments = []) {
  return fragments.slice(0, 6).map((f, idx) => ({
    label: String(f.label || `Influence ${idx + 1}`).slice(0, 42),
    from: String(f.from || "Unknown origin"),
    percentage: Math.max(8, Math.min(30, Math.round(Number(f.percentage) || 12))),
    thread: String(f.thread || "Lineage inferred from structure and style."),
  }));
}

function normalizeRemix(remix = {}, nodes = []) {
  const fallbackLabel = `Remix: ${nodes.slice(0, 3).map((n) => n.label).join(" + ")}`;
  return {
    label: String(remix.label || fallbackLabel).slice(0, 64),
    thesis: String(remix.thesis || "A deliberate recombination that keeps source lineage visible."),
    manifesto: String(
      remix.manifesto ||
        "Built from known influences, recomposed with intent. The inheritance stays visible."
    ),
    friction: String(
      remix.friction || "Tension: balancing coherence with contrast across inherited styles."
    ),
    execution: String(
      remix.execution || "Execution: prototype quickly, preserve citation clarity, iterate on composition."
    ),
    recipe: Array.isArray(remix.recipe) && remix.recipe.length
      ? remix.recipe.slice(0, 8).map((line) => String(line))
      : nodes.map((n) => `${n.label}: reinterpret ${n.from || "the source"} through a new context.`),
  };
}

function buildAnthropicHeaders(apiKey) {
  return {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": ANTHROPIC_VERSION,
    "anthropic-dangerous-direct-browser-access": "true",
  };
}

async function parseAnthropicError(res) {
  const body = await res.text();
  try {
    const parsed = JSON.parse(body);
    const message = parsed?.error?.message || parsed?.message || body;
    return `Claude API error (${res.status}): ${message}`;
  } catch {
    return `Claude API error (${res.status}): ${body}`;
  }
}

async function postAnthropic(apiKey, payload) {
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: buildAnthropicHeaders(apiKey),
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(await parseAnthropicError(res));
  }
  return res.json();
}

function getIntensityProfile(intensity = "standard") {
  return DEPTH_INTENSITY[intensity] || DEPTH_INTENSITY.standard;
}

async function callClaudeUnremix(subject, depth, apiKey, intensity = "standard") {
  let lastError;
  const profile = getIntensityProfile(intensity);
  for (const model of CLAUDE_MODELS) {
    try {
      const data = await postAnthropic(apiKey, {
        model,
        max_tokens: intensity === "profound" ? 1200 : intensity === "deep" ? 1050 : 900,
        system: UNREMIX_SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `Unremix this work or idea: "${subject}".
Current recursion depth: ${depth}.
Depth intensity: ${intensity}.
Fragment target: ${profile.fragmentCount}.
Thread requirement: ${profile.threadRule}
Directive: ${profile.unremixDirective}`,
          },
        ],
      });
      const text = (data.content || [])
        .filter((item) => item.type === "text")
        .map((item) => item.text || "")
        .join("\n");
      const parsed = toJson(text);
      return {
        verdict: String(parsed.verdict || `${subject} is inherited structure with a fresh surface.`),
        fragments: normalizeFragments(parsed.fragments),
        source: "claude",
      };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Claude request failed.");
}

async function callClaudeRemix(nodes, apiKey, contextLabel = "", intensity = "standard") {
  let lastError;
  const profile = getIntensityProfile(intensity);
  const ingredients = nodes.map((n) => ({
    label: n.label,
    from: n.from,
    percentage: n.percentage,
    thread: n.thread,
  }));

  for (const model of CLAUDE_MODELS) {
    try {
      const data = await postAnthropic(apiKey, {
        model,
        max_tokens: intensity === "profound" ? 980 : intensity === "deep" ? 820 : 700,
        system: REMIX_SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: JSON.stringify({
              parent: contextLabel || "Untitled source",
              depthIntensity: intensity,
              ingredients,
              instruction:
                `Create one refined remix concept with elegant product/story copy and a practical recipe. ${profile.remixDirective}`,
            }),
          },
        ],
      });
      const text = (data.content || [])
        .filter((item) => item.type === "text")
        .map((item) => item.text || "")
        .join("\n");
      return { ...normalizeRemix(toJson(text), nodes), source: "claude" };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Claude remix request failed.");
}

export async function validateClaudeApiKey(apiKey) {
  const trimmed = apiKey.trim();
  if (!trimmed) throw new Error("Please provide a Claude API key.");
  if (!trimmed.startsWith("sk-ant-")) {
    throw new Error("Invalid Claude key format. Expected key starting with sk-ant-");
  }

  try {
    let lastError;
    for (const model of CLAUDE_MODELS) {
      try {
        await postAnthropic(trimmed, {
          model,
          max_tokens: 12,
          messages: [{ role: "user", content: "Reply with the single word: ok" }],
        });
        return { ok: true };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("Claude key validation failed.");
  } catch (error) {
    if (String(error.message || "").includes("Failed to fetch")) {
      throw new Error(
        "Request blocked by browser/network. Use localhost and ensure Anthropic is reachable."
      );
    }
    throw error;
  }
}

function explainClaudeFallback(error) {
  const message = String(error?.message || "Unknown Claude error.");
  if (message.includes("Failed to fetch")) {
    return "Claude request failed (network or browser block). Falling back to local mode.";
  }
  return "Claude request failed. Falling back to local mode.";
}

function localUnremix(subject, depth = 0, intensity = "standard") {
  const profile = getIntensityProfile(intensity);
  const forceSix = profile.fragmentCount === "6";
  const fragmentCount = forceSix ? 6 : 4 + (hash(subject) % 2);
  const picks = pickDeterministic(`${subject}:${depth}`, fragmentCount);
  const raw = picks.map((p, idx) => 12 + ((hash(subject + p.label + idx) % 14)));
  const total = raw.reduce((a, b) => a + b, 0);
  const target = 78 + (hash(`${subject}:${depth}:target`) % 15);
  const percentages = raw.map((n) => Math.max(8, Math.round((n / total) * target)));

  const verdicts = [
    `${subject} is memory with better branding.`,
    `${subject} sounds new only if history is muted.`,
    `${subject} is a collage that forgot to cite itself.`,
    `${subject} is ancestral code wearing fresh UI.`,
  ];
  const verdict = verdicts[hash(`${subject}:${depth}:verdict`) % verdicts.length];

  return {
    verdict,
    fragments: picks.map((pick, i) => ({
      label: pick.label,
      from: pick.from,
      percentage: percentages[i],
      thread:
        intensity === "standard"
          ? pick.thread
          : `${pick.thread} Earlier precursor: this pattern echoes older formal logic carried across eras.`,
    })),
    source: "local",
  };
}

export async function unremixIdea(subject, depth = 0, apiKey = "", intensity = "standard") {
  const trimmed = apiKey.trim();
  if (!trimmed) return localUnremix(subject, depth, intensity);
  try {
    return await callClaudeUnremix(subject, depth, trimmed, intensity);
  } catch (error) {
    const fallback = localUnremix(subject, depth, intensity);
    return {
      ...fallback,
      warning: explainClaudeFallback(error),
      error: String(error?.message || "Unknown Claude error."),
    };
  }
}

function localRemix(nodes, intensity = "standard") {
  const labels = nodes.map((n) => n.label);
  const fusionName = labels.slice(0, 3).join(" + ");
  const thesis = [
    "A clear, buildable hybrid that turns historical influences into a new practical form.",
    "A deliberate recombination where every ingredient remains visible and useful.",
    "A modern artifact that cites its ancestry instead of pretending novelty.",
  ][hash(labels.join("|")) % 3];
  const manifestoSeed = [
    "This remix rejects originality theater. It treats influence as infrastructure and composition as craft.",
    "Nothing here is hidden: each lineage is named, transformed, and put to work in the final form.",
    "The value is not novelty from nowhere; the value is precision in what gets combined and why.",
  ][hash(labels.join("|") + ":m") % 3];
  const manifesto =
    intensity === "standard"
      ? manifestoSeed
      : `${manifestoSeed} It increases depth by preserving historical tension while building a coherent contemporary form.`;

  return normalizeRemix({
    label: `Remix: ${fusionName}`,
    thesis,
    manifesto,
    recipe: nodes.map(
      (n) => `${n.label}: translate ${(n.percentage ?? "?")} percent of its logic into the new composition.`
    ),
  }, nodes);
}

export async function remixIdea(nodes, apiKey = "", contextLabel = "", intensity = "standard") {
  const trimmed = apiKey.trim();
  if (!trimmed) return localRemix(nodes, intensity);
  try {
    return await callClaudeRemix(nodes, trimmed, contextLabel, intensity);
  } catch {
    return localRemix(nodes, intensity);
  }
}
