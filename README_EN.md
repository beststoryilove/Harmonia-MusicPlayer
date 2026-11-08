<div align="center">

# 🎵 Harmonia Music Player

<!-- Language Switch / 语言切换 -->
[**中文**](./README.md) | [**English**](./README_EN.md)

[![Banner](https://img.shields.io/badge/Harmonia-Make_music_at_your_fingertips-ff2d55?style=for-the-badge&logo=applemusic&logoColor=white)](https://github.com/beststoryilove/Harmonia-MusicPlayer)

<br/>

*🎶 Make music at your fingertips.*

---

</div>

## 📖 Introduction

**Harmonia** is a browser-based online music player. Inspired by the design language of **Apple Music** and the interaction aesthetics of **iOS**, it is dedicated to providing a smooth, elegant, and feature-rich music playback experience on the web.

The project is built with a pure front-end tech stack (HTML / CSS / Vanilla JS) and runs without any backend service. Music data comes from **NetEase Cloud Music** and **KuGou Music**, with word-by-word lyrics rendering powered by [AMLL](https://github.com/amll-dev/applemusic-like-lyrics).

> ✨ **Core Philosophy**: Simplicity, Elegance, Enjoyment — making every playback a delight.

---

## 🚀 Quick Start

**Online**: just open the GitHub Pages URL — no installation required.

**Local**: this is a pure static site — **no build step, no dependencies**. Pick any:

```bash
# Option 1: Python (usually preinstalled)
cd Harmonia-MusicPlayer
python -m http.server 8080

# Option 2: Node.js
npx serve .

# Option 3: open main.html directly in a browser
```

Then visit `http://localhost:8080`.

> ⚠️ **Serve over HTTP** rather than double-clicking the file (`file://`):
> browsers apply stricter CORS/media rules to `file://`, which may break audio, cover art, or lyrics loading.
>
> 📌 On first visit you must accept the terms; KuGou features (playlist sync, VIP quality) require signing in via **Settings → Account**.

---

## ✨ Features

### 🎵 Multi-Source Playback

<table>
  <tr>
    <td align="center"><b>NetEase Cloud</b></td>
    <td align="center"><b>KuGou</b></td>
  </tr>
  <tr>
    <td>Massive Chinese music library</td>
    <td>High-quality audio, VIP access</td>
  </tr>
</table>

- **Dual source** switching: NetEase Cloud & KuGou
- KuGou quality options: **128 MP3 / 320 MP3 / FLAC / Lossless**
- KuGou account login (QR code / phone), sync playlists & claim Concept VIP

### 🎤 Word-by-Word Lyrics (AML)

- **AMLL (Apple Music-like Lyrics)** engine (core 0.6.0 + lyric 1.1.0, bundled locally) with word-by-word filling animation
- Translation / Romanization toggle
- **TTML** advanced lyrics format support: duets (`ttm:agent`), background vocals (`x-bg`),
  **Apple-style Head Sidecar translations/transliterations** (`iTunesMetadata`), **Ruby annotations** (`tts:ruby`)
- Lyrics parsing prefers AMLL's official parsers (`parseLrcLike` / `parseYrc` / `parseQrc` / `parseTTML`),
  covering the LRC family (LRC / LRC A2 / SPL / ESLyric) and per-platform word-level formats
- Freely switch between Classic and AMLL modes
- Multiple animation modes: **Visual Priority / Performance Priority / Preview**

### 🏝️ Dynamic Island

- Inspired by Apple iPhone 14 Pro's Dynamic Island
- Collapsed state shows "Now Playing"; tap to expand the search panel
- Integrated search box, results, pagination, and error display
- Toast message support

### 📋 Playlists & Song Sheets

- **Playlist**: Add, remove, drag-to-reorder, batch management
- **Favorites**: One-tap to save favorite songs
- **History**: Auto-recorded, up to 50 tracks
- **My Playlists**: Create local playlists / Sync KuGou playlists
- A-Z sort, custom sort, source filter
- Context menu "Add to Playlist" (with touch long-press support)

### 🎨 Visual Design

- Album art **3D tilt** effect (mouse-follow parallax)
- **Liquid Glass** frosted-glass UI aesthetic
- Dynamic background color based on album cover palette
- **Fluid animation** background layer
- Player layout: **Harmonia Classic / Apple Music** style toggleable

### 🎛️ Audio Equalizer

- **10-band EQ** (31Hz ~ 16kHz)
- **13 built-in presets**: Flat, Warm, Bass Boost, Deep Bass, Vocal, Podcast, Bright, Electronic, Rock, Classical, Jazz, Acoustic, Dance
- Custom Preamp gain (±12dB)
- Real-time processing via **Web Audio API**

### 🔗 Sharing & Export

- **Share Card**: Generate beautiful posters (1080×1920), copy to clipboard or download
- **Mini Player**: PiP (Picture-in-Picture) window for desktop floating playback
- **Desktop Lyrics**: Via PiP or WebSocket connection
- **Save Album Art**: One-tap download of current cover

### 🌐 AI Translation (Experimental)

- Integrated **GLM-4.7-Flash** AI translation
- Two modes: "Translate foreign songs only" / "Translate all foreign songs"
- Auto-translate lyrics to Chinese with line-by-line comparison

### ⌨️ Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Space` | Play / Pause |
| `← / →` | Previous / Next track |
| `↑ / ↓` | Volume ±5% |
| `L` | Toggle lyrics |
| `S` | Focus search |
| `M` | Open / Close sidebar |
| `R` | Cycle play mode |
| `P` | Share card |
| `D` | Mini player |
| `Tab` | Expand / Collapse Dynamic Island |
| `?` | Shortcuts list |
| `Esc` | Close modal |

### 📱 Responsive Design

- Fully responsive across **desktop / tablet / phone**
- Mobile-exclusive fullscreen lyrics mode
- Touch drag-sort, long-press context menu
- Smart degradation (disables heavy blur on mobile for battery saving)

---

## 🏗️ Architecture

```
Harmonia-MusicPlayer/
├── index.html             # Landing page (smart redirect to main.html)
├── main.html              # Main page (full DOM & all modals, 1400+ lines)
├── favicon.ico            # Site icon
│
├── css/                   # Styles (19 files)
│   ├── variables.css      # CSS variables / fonts / liquid-glass params
│   ├── base.css           # Global reset & common components
│   ├── titlebar.css       # Desktop custom title bar
│   ├── layout.css         # Main layout
│   ├── dialog.css         # Unified modal shell (overlay / centered surface / motion)
│   ├── splash.css         # Splash loading animation
│   ├── fab-island.css     # Bottom capsule menu bar
│   ├── sidebar.css        # Playlists / My playlists / Playlist detail
│   ├── search.css         # Search panel & result list
│   ├── player.css         # Player controls (cover / progress / volume / EQ)
│   ├── lyrics.css         # Lyrics view & animations
│   ├── settings.css       # Settings panel
│   ├── discovery.css      # Discover music (charts / personal FM / daily)
│   ├── share.css          # Share card modal
│   ├── comments.css       # Song comments
│   ├── dynamic-bg.css     # Dynamic background
│   ├── consent.css        # Terms / privacy consent gate
│   ├── responsive.css     # Responsive & mobile adaptations
│   ├── liquid-glass-v2.css# Liquid glass material (refraction mode)
│   ├── fonts/             # Fonts (PingFang SC / SF Pro, 4 woff2)
│   └── vendor/
│       └── amll-core.css  # AMLL lyrics engine styles (same version as bundle)
│
├── js/                    # Scripts (17 files, zero deps, no bundler)
│   ├── main.js            # Main logic (~17,700 lines)
│   │   ├── Dynamic Island control & toasts
│   │   ├── Play / pause / track switching / gapless preload
│   │   ├── Smart transition mixing (BPM / key / loudness matching)
│   │   ├── Search / pagination
│   │   ├── Lyrics parsing (LRC / YRC / QRC / KRC / TTML) & rendering
│   │   ├── Playlist CRUD & playlist session queue
│   │   ├── KuGou API / login / VIP claim
│   │   ├── Equalizer (Web Audio, 10-band)
│   │   ├── PiP & desktop lyrics
│   │   ├── Share card assembly & export (3 templates)
│   │   ├── Settings persistence / shortcuts / init
│   │   └── Unified dialog lifecycle wiring (dialog-manager)
│   ├── dialog-manager.js  # Modal controller (open/close / mutual exclusion / focus trap / scroll lock)
│   ├── fab-island.js      # Bottom capsule menu bar interaction engine
│   ├── liquid-glass-v2.js # Liquid glass refraction renderer
│   ├── dynamic-bg.js      # Dynamic background engine
│   ├── cover-scale.js     # Cover scaling tied to playback state
│   ├── automix.js         # AutoMix early dispatch
│   ├── automix-analysis.js# Audio analysis (BPM / key / energy)
│   ├── automix-worker.js  # Audio analysis worker
│   ├── stFlacRepair.js    # FLAC / WAV tail repair (smart transition)
│   ├── consent.js         # Consent gate logic
│   ├── splash.js          # Splash animation controller
│   ├── titlebar.js        # Desktop title bar (window controls)
│   ├── lib/
│   │   ├── pure.js        # Pure function library (unit-testable in Node)
│   │   ├── share-cards.js # Share card rendering (3 templates + QR matrix)
│   │   ├── net-scheduler.js   # Network rate limiting & scheduling
│   │   ├── settings-search.js # In-settings search (pinyin index)
│   │   └── github-feed.js # GitHub feed (dev progress block)
│   └── vendor/            # Bundled AMLL bundles (do not edit manually)
│       ├── amll-core.bundle.mjs
│       ├── amll-lyric.bundle.mjs
│       ├── amll-bg.bundle.mjs
│       └── THIRD-PARTY-NOTICES.txt
│
├── fonts/                 # Font backup copy (identical to css/fonts/)
│
├── agreement.html         # Terms of service
├── privacy.html           # Privacy policy
├── tiaokuan.html          # Terms page
├── Q&A.html               # FAQ
├── qrcode_1779913195527.jpg # Community QR code
├── LICENSE                # Project license
├── LICENSE-AMLL.txt       # AMLL license (AGPL)
├── THIRD-PARTY-NOTICES.txt# Third-party notices
│
└── .github/workflows/
    └── static.yml         # GitHub Pages auto deploy
```

### Tech Stack

| Category | Technology |
|----------|------------|
| **Markup** | HTML5 |
| **Styles** | CSS3 (Liquid Glass, Flexbox, Grid, Animation, Backdrop Filter) |
| **Script** | Vanilla JavaScript (ES6+) / Zero dependencies |
| **Lyrics Engine** | [@applemusic-like-lyrics/core](https://github.com/amll-dev/applemusic-like-lyrics) 0.6.0 + [lyric](https://github.com/amll-dev/applemusic-like-lyrics) 1.1.0 (bundled locally, shipped with the repo) |
| **Audio Processing** | Web Audio API (10-band EQ / mixing console / loudness analysis) |
| **Desktop Extension** | Picture-in-Picture API / WebSocket |
| **Icons** | [Font Awesome 6.4](https://fontawesome.com/) |
| **Fonts** | Apple PingFang / SF Pro |
| **Deployment** | GitHub Pages (static hosting, no build step) |

---

## 🤖 AI Models Used

> During the development of Harmonia, the following AI models provided significant assistance in code writing, architecture design, and feature implementation.

AI models used in this project (sorted A-Z):

- **ChatGPT** (including GPT4.5, GPT5, GPT5.1-5.5)
- **Deepseek** (including R1, V3, V3.1, V3.2, V3.2 speciale, V4)
- **Gemini** (including 3.0Pro, 3.1Pro)
- **Grok** (including v4.1-4.3)
- **Qwen** (including v3.5-v3.6 full series)
- **阶跃星辰 / StepFun** (including step-3.7-flash)
- **LongCat** (including LongCat-2.0)

---

## 💬 Community & Communication

We welcome all users to join our community, report issues, share playlists, or suggest improvements!

| Channel | Link |
|---------|------|
| 🌐 **Official Blog** | [azalkmin.abrdns.com](https://azalkmin.abrdns.com) |
| 💬 **QQ Group** | [Click to join](https://qm.qq.com/q/p4WYBXFGNO) |

---

## 🙏 Acknowledgements

During the development of Harmonia, we received help from many open-source projects, APIs, and resources. Our sincere gratitude goes to:

| Project / Resource | Usage |
|--------------------|-------|
| [GD 音乐台开发者 API](https://music-api.gdstudio.xyz) | Music API provider |
| [酷狗音乐 API](https://github.com/MakcRe/KuGouMusicApi) | KuGou Music API provider (Vercel deployment) |
| Apple **PingFang** / **SF Pro** | Font resources |
| [Font Awesome](https://fontawesome.com/) | Icon library |
| [Apple Music](https://music.apple.com/) & [iOS](https://www.apple.com/ios/) | Design inspiration |
| [mengobs/musicplayer](https://github.com/mengobs/musicplayer) | Lyrics display reference |
| [AMLL (Apple Music-like Lyrics)](https://github.com/amll-dev/applemusic-like-lyrics) | Word-by-word lyrics engine |

---

## ⭐ Star History

<a href="https://www.star-history.com/?repos=beststoryilove%2FHarmonia-MusicPlayer&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=beststoryilove/Harmonia-MusicPlayer&type=date&theme=dark&legend=top-left&sealed_token=C2sXo2xteHl-YGu_ze9nxubSyAu0-y2tU29lSfrLFAyajp6-wGQeipMCqY_5mGkAIDqdBploZ0Ojp2q_UAqHjGkcw1oTty3ygXHbX8X6ZBY1gobDkexPo0hdpHZ8ZbODv4ylrPTZjaNrMj6zbKm3GhvbKP-MBo6wW48L-Q3CnedV1TWSsxaxytxOxLDP" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=beststoryilove/Harmonia-MusicPlayer&type=date&legend=top-left&sealed_token=C2sXo2xteHl-YGu_ze9nxubSyAu0-y2tU29lSfrLFAyajp6-wGQeipMCqY_5mGkAIDqdBploZ0Ojp2q_UAqHjGkcw1oTty3ygXHbX8X6ZBY1gobDkexPo0hdpHZ8ZbODv4ylrPTZjaNrMj6zbKm3GhvbKP-MBo6wW48L-Q3CnedV1TWSsxaxytxOxLDP" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=beststoryilove/Harmonia-MusicPlayer&type=date&legend=top-left&sealed_token=C2sXo2xteHl-YGu_ze9nxubSyAu0-y2tU29lSfrLFAyajp6-wGQeipMCqY_5mGkAIDqdBploZ0Ojp2q_UAqHjGkcw1oTty3ygXHbX8X6ZBY1gobDkexPo0hdpHZ8ZbODv4ylrPTZjaNrMj6zbKm3GhvbKP-MBo6wW48L-Q3CnedV1TWSsxaxytxOxLDP" />
 </picture>
</a>

---

<div align="center">

🌟 **If Harmonia brings you the joy of music, we'd love a Star!** 🌟

<sub>Built with ❤️ and AI · Make music at your fingertips</sub>

</div>
