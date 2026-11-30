<div align="center">

# BoschDreams 7V

### *Seven cameras. One dreamed world.*

**A Multi-View Generative World Model for Autonomous Driving Simulation**  
*Robert Bosch (CN) · Bosch China (XC-CN)*

<p>
  <a href="https://jiangchaokang.github.io/boschdreams-7v-report/">
    <img src="https://img.shields.io/badge/🌐_Interactive_Report-Live_Site-0A66C2?style=for-the-badge" alt="Interactive Report">
  </a>
  <a href="https://arxiv.org/pdf/2611.36334">
    <img src="https://img.shields.io/badge/📄_Technical_Report-arXiv_2611.36334-B31B1B?style=for-the-badge" alt="Technical Report on arXiv">
  </a>
  <a href="./DOCS.md">
    <img src="https://img.shields.io/badge/🛠️_Repo_Docs-Architecture_%26_Tools-2EA44F?style=for-the-badge" alt="Technical Documentation">
  </a>
</p>

<p>
  <a href="#-quick-access">Quick Access</a> •
  <a href="#-overview">Overview</a> •
  <a href="#-key-innovations">Key Innovations</a> •
  <a href="#-interactive-demos">Demos</a> •
  <a href="#-state-of-the-art-results">Results</a> •
  <a href="#-citation">Citation</a>
</p>

</div>

---

## 🔑 Quick Access

> [!IMPORTANT]
> **View the Interactive Technical Report & Video Demos:**  
> 👉 **Webpage:** https://jiangchaokang.github.io/boschdreams-7v-report/ *(open to everyone, no password)*
>
> **Read the Full Paper:**  
> 👉 **Technical Report (arXiv):** https://arxiv.org/pdf/2611.36334

<!-- TODO: Replace with a high-resolution teaser GIF or banner image of your 7-camera synchronized rollout -->
<div align="center">
  <img src="assets/static/fig1-dark.webp" alt="BoschDreams 7V Multi-View Teaser" width="100%">
  <br>
  <em>Figure 1: Synchronized 7-camera world generation with BoschDreams 7V. <!-- TODO: Add brief 1-sentence caption --></em>
</div>

---

## 📖 Overview

**BoschDreams 7V** is a generative world model developed at **Robert Bosch (CN)** designed to synthesize coherent, high-fidelity **7-camera surround-view driving videos** for closed-loop autonomous driving simulation.

<!-- TODO: Replace with 2–3 concise sentences summarizing the core problem solved and the high-level approach from your paper's abstract. -->
> **TL;DR:** `[Insert 1–2 sentence core takeaway — e.g., BoschDreams 7V unifies 7-view spatial geometry, temporal dynamics, and multi-modal action control to dream photorealistic, physically plausible driving worlds at scale.]`

---

## ✨ Key Innovations & Advantages

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎥 Native 7-View Consistency</h3>
      <!-- TODO: Fill in specific mechanism (e.g., cross-view attention, 3D positional encoding) -->
      Maintains strict cross-camera geometric and photometric alignment across all seven surround-view sensors without seam artifacts.
    </td>
    <td width="50%" valign="top">
      <h3>🕹️ Fine-Grained Controllability</h3>
      <!-- TODO: Fill in control signals (e.g., ego trajectory, 3D bounding boxes, HD maps, text/weather) -->
      Supports flexible conditioning over ego actions, dynamic agents, and environmental factors for targeted scenario generation.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⏳ Long-Horizon Temporal Coherence</h3>
      <!-- TODO: Fill in streaming / autoregressive / keyframe innovation -->
      Generates stable, drift-free rollouts over extended horizons suitable for closed-loop planning and policy evaluation.
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Production-Oriented Efficiency</h3>
      <!-- TODO: Fill in inference speed, distillation, or architecture efficiency highlights -->
      Designed for high-throughput simulation pipelines with strong visual fidelity and practical inference latency.
    </td>
  </tr>
</table>

---

## 🎬 Interactive Demos

All high-resolution interactive video demonstrations are hosted on the **[Project Webpage](https://jiangchaokang.github.io/boschdreams-7v-report/)**. Every demo adapts to the visitor's connection, so it starts quickly even on slow links. Below is a guide to each demo showcase and the core capability it highlights:

<!-- TODO: Update demo names, descriptions, and direct anchor links (if applicable) to match the exact sections on your webpage -->

| Demo Showcase | Demonstrated Capability | Key Advantage Highlighted |
| :--- | :--- | :--- |
| **1. Synchronized 7-View Generation** | Joint synthesis of all 7 camera streams from a unified world representation | Eliminates cross-view flickering and preserves object continuity across camera boundaries |
| **2. Action & Trajectory Control** | Conditioning future rollouts on ego-vehicle control commands / planned trajectories | Enables faithful closed-loop simulation and counterfactual driving evaluation |
| **3. Long-Horizon Rollouts** | Extended autoregressive video generation over complex urban & highway scenes | Mitigates temporal error accumulation and preserves sharp structural detail over time |
| **4. Multi-Condition Editing** | Modifying weather, lighting, traffic density, or agent behaviors on demand | Accelerates data augmentation and stress-testing across rare corner cases |
| **5. Visual Comparisons vs. Baselines** | Side-by-side multi-view comparisons against prior driving world models | Demonstrates superior realism, geometric consistency, and controllability |

---

## 🏆 State-of-the-Art Results

BoschDreams 7V achieves state-of-the-art performance across visual generation quality, multi-view consistency, and downstream perception/simulation benchmarks.

<!-- TODO: Replace placeholder metrics and baselines with the exact Table 1 / Table 2 results from the technical report -->

| Method | Views | Resolution | FID ↓ | FVD ↓ | Multi-View Consistency ↑ | Downstream Metric ↑ |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| *Baseline A* | 6V / 7V | `TBD` | `—` | `—` | `—` | `—` |
| *Baseline B* | 6V / 7V | `TBD` | `—` | `—` | `—` | `—` |
| **BoschDreams 7V (Ours)** | **7V** | **`TBD`** | **`TBD`** | **`TBD`** | **`TBD`** | **`TBD`** |

> 📊 *For complete quantitative tables, ablation studies, and evaluation protocols, please consult Section `[X]` of our [Technical Report (arXiv)](https://arxiv.org/pdf/2611.36334).*

---

## 📢 News & Roadmap

- **[2026-11]** 📚 Technical report released on **arXiv**: https://arxiv.org/pdf/2611.36334
- **[2026-11]** 🌐 The interactive demo webpage is now fully public, with adaptive-quality video streaming.
- **[Upcoming]** 🧩 Additional interactive demos and evaluation details.

---

## 🛠️ Repository Architecture & Developer Guide

Looking for repository structure, build scripts, video tiers and streaming, or asset optimization tips?  
👉 Please see the dedicated **[Technical & Repository Guide (`DOCS.md`)](./DOCS.md)**.

---

## 📝 Citation

If you find **BoschDreams 7V** useful in your research or engineering work, please cite our technical report:

```bibtex
@techreport{boschdreams7v2026,
  title         = {BoschDreams-7V: Controllable Surround-View Video World Model for Long-Horizon Autonomous Driving},
  author        = {Jiang, Chaokang and BoschDreams Team},
  institution   = {Robert Bosch (CN)},
  year          = {2026},
  eprint        = {2611.36334},
  archivePrefix = {arXiv},
  url           = {https://arxiv.org/pdf/2611.36334}
}
```

---

## 📬 Contact

For research discussions, collaborations, or inquiries regarding **BoschDreams 7V**:

- **Maintainer:** Chaokang Jiang ([@jiangchaokang](https://github.com/jiangchaokang/)) · World Models Algorithm Engineer @ Bosch China (XC-CN)
- **Email:** `jck98@foxmail.com`

---

<div align="center">
  <sub>© 2026 Robert Bosch (CN). All rights reserved.</sub>
</div>
