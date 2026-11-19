You are redesigning the UI of my AI chat web app. Work ONLY in the
public/ folder (index.html, style.css, script.js). Do NOT touch
server.js, package.json, or .env. Never open or print the .env file.

First, show me a short plan of what you will change. Do not edit
anything until I approve.

DESIGN DIRECTION: "organic & warm"
- Colors: warm cream background (#F6F1E7), deep forest green (#2F4A3A)
  main accent, terracotta (#C4704F) secondary accent, soft
  charcoal-brown text (#3B332B). Define all colors as CSS variables
  in :root.
- Dark mode: warm dark brown/olive tones (NOT cold blue-black),
  toggled with a button, remembered in localStorage.
- Shapes: rounded corners (16-24px), soft layered shadows, slightly
  organic border-radius on message bubbles. No harsh grey borders.
- Typography: friendly serif for the title (Fraunces or Lora) and a
  humanist sans for chat text (Nunito or DM Sans) via Google Fonts.
- Details: subtle paper-grain or soft gradient background, small
  leaf/sprout inline-SVG logo in the header, calm gentle feel.

UX IMPROVEMENTS:
- Messages fade/slide in gently (respect prefers-reduced-motion).
- Animated three-dot typing indicator instead of "Thinking...".
- Auto-growing textarea, Enter to send, Shift+Enter for new line.
- Send button disabled while waiting.
- Friendly empty state with 3 clickable example prompts.
- A "New chat" button that clears the conversation.
- Fully responsive (mobile first), good contrast, visible focus
  states, aria-labels on buttons.

RULES:
- Plain HTML/CSS/vanilla JS only. No frameworks, no build step.
- Keep the existing chat logic working: POST /api/chat with
  { messages: history } and show data.reply or data.error.
- Work in small steps: (1) CSS variables + layout, (2) bubbles +
  header, (3) typing indicator + animations, (4) dark mode + empty
  state + New chat. Pause after each step so I can test in the browser.