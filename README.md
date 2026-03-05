# The Unremixer

Reverse-entropy creative analysis tool.

**Premise:** Nothing is original. Everything is remix.  
The app lets you deconstruct an artifact into lineage (**Unremix mode**) and then recombine selected influences into a new concept (**Remix mode**).

## What It Does

- Builds an interactive force graph of influences
- Supports recursive decomposition (double-click nodes to go deeper)
- Supports ingredient selection and recomposition into a new remix artifact
- Uses Claude (user-supplied API key) when available
- Falls back to a deterministic local engine if Claude is unavailable
- Offers depth profiles for stronger analysis and copy:
  - `standard`
  - `deep`
  - `profound`

## Product Modes

- **Unremix**
  - Input a song/product/idea
  - Generate influence fragments with percentages + lineage threads
  - Expand fragments recursively
- **Remix**
  - Select graph ingredients
  - Generate a composed output with:
    - `label`
    - `thesis`
    - `manifesto`
    - `friction`
    - `execution`
    - `recipe`

## Tech Stack

- React + Vite
- D3 force simulation
- Anthropic Messages API (browser call with user key)

## Getting Started

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Using Claude

1. Paste your Claude key in the app (`sk-ant-...`)
2. Click **Save Key**
3. The app verifies the key before enabling Claude

If verification fails, the app stays in local mode and shows an error message.

## Security Notes

### Current behavior

- No hardcoded Claude keys are stored in source files.
- User key is stored in browser `localStorage` under:
  - `unremixer_claude_api_key`
- Key is never embedded in URLs.
- On API failure, app falls back to local mode.

### Important production recommendation

For a real deployment, **do not send Anthropic requests directly from the browser**.  
Use a server-side proxy so user keys are never exposed to client runtime or browser storage.

## Key Leak Audit (Current Workspace)

Quick scan performed for:

- `sk-ant-...` token patterns
- hardcoded `x-api-key` values
- `.env` files in the project root

Result: **no leaked real API keys found** in project source.  
Only expected references exist (placeholder text, key validation checks, API header usage).

## Scripts

- `npm run dev` - Start local development server
- `npm run build` - Create production build
- `npm run preview` - Preview production build locally

## Project Structure

- `src/TheUnremixer.jsx` - Main UI, graph interactions, mode flow
- `src/unremixEngine.js` - Claude/local generation logic and prompt strategy
- `src/main.jsx` - App entrypoint
- `src/App.jsx` - App wrapper

---

If you want to harden this further, next step is a tiny server proxy with ephemeral session tokens and zero persistent key storage.
