const TEMPLATES = {
  blank: { name: "Blank board", description: "Start from an empty canvas", build: () => [] },

  retro: {
    name: "Retrospective",
    description: "Went well / To improve / Action items",
    build: () => {
      const cols = [
        { title: "😀 Went well", color: "#bbf7d0", notes: ["Shipped on time", "Great pairing sessions"] },
        { title: "🤔 To improve", color: "#fbcfe8", notes: ["Flaky CI pipeline", "Too many meetings"] },
        { title: "🚀 Action items", color: "#bfdbfe", notes: ["Fix flaky tests — owner?"] },
      ];
      const out = [];
      cols.forEach((c, i) => {
        const x = i * 520;
        out.push({ type: "frame", x, y: 0, w: 480, h: 760, text: c.title, color: "#f8fafc" });
        c.notes.forEach((t, j) =>
          out.push({ type: "sticky", x: x + 30 + (j % 2) * 215, y: 70 + Math.floor(j / 2) * 215, w: 200, h: 200, text: t, color: c.color }),
        );
      });
      out.push({ type: "text", x: 0, y: -90, w: 900, h: 60, text: "Sprint retrospective", fontSize: 36, color: "#111827" });
      return out;
    },
  },

  journey: {
    name: "User journey",
    description: "Stages × actions, thoughts and pain points",
    build: () => {
      const stages = ["Discover", "Sign up", "First use", "Habit", "Advocate"];
      const rows = [
        { label: "Actions", color: "#bfdbfe" },
        { label: "Thoughts", color: "#fde68a" },
        { label: "Pain points", color: "#fbcfe8" },
        { label: "Opportunities", color: "#bbf7d0" },
      ];
      const out = [{ type: "text", x: 0, y: -100, w: 900, h: 60, text: "User journey map", fontSize: 36, color: "#111827" }];
      stages.forEach((s, i) => {
        out.push({ type: "rect", x: 200 + i * 240, y: 0, w: 220, h: 64, text: s, color: "#e0e7ff" });
        if (i > 0) out.push({ type: "connector", x: 200 + i * 240 - 20, y: 32, w: 20, h: 0, text: "", color: "#6366f1" });
      });
      rows.forEach((r, j) => {
        out.push({ type: "text", x: 0, y: 100 + j * 240 + 80, w: 180, h: 40, text: r.label, fontSize: 20, color: "#334155" });
        stages.forEach((_, i) =>
          out.push({ type: "sticky", x: 210 + i * 240, y: 100 + j * 240, w: 200, h: 200, text: "", color: r.color }),
        );
      });
      return out;
    },
  },

  brainstorm: {
    name: "Brainstorm",
    description: "A central question with idea space around it",
    build: () => {
      const out = [{ type: "ellipse", x: 0, y: 0, w: 320, h: 160, text: "What should we build next?", color: "#e0e7ff" }];
      const ring = ["", "", "", "", "", ""];
      ring.forEach((_, i) => {
        const a = (i / ring.length) * Math.PI * 2;
        out.push({
          type: "sticky",
          x: 160 + Math.cos(a) * 420 - 100,
          y: 80 + Math.sin(a) * 320 - 100,
          w: 200,
          h: 200,
          text: "",
          color: ["#fde68a", "#fbcfe8", "#bfdbfe", "#bbf7d0", "#ddd6fe", "#fed7aa"][i],
        });
      });
      return out;
    },
  },
};

const templateList = () => Object.entries(TEMPLATES).map(([id, t]) => ({ id, name: t.name, description: t.description }));

module.exports = { TEMPLATES, templateList };
