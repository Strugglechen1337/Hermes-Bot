import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./styles/app.css";
import "./styles/today.css";
import "./styles/chatMenus.css";
import "./styles/mobile.css";
import {readPref} from "./lib/localOptions";
import { watchSideRail } from "./lib/sideRail";
import { watchResumePoint } from "./lib/resumePoint";
document.documentElement.dataset.accent = readPref("accent", "amber");
document.documentElement.dataset.reading = readPref("reading", "normal");
document.documentElement.classList.toggle("compact",readPref("compact")==="1");
watchSideRail();
watchResumePoint();

// Automatically recover if a backgrounded PWA requests a stale hashed chunk after a live deploy
window.addEventListener("vite:preloadError", (event) => {
  try {
    const key = "hp.chunkReloadAt";
    const last = Number(sessionStorage.getItem(key) || "0");
    if (Date.now() - last > 15_000) {
      sessionStorage.setItem(key, String(Date.now()));
      event.preventDefault();
      window.location.reload();
    }
  } catch {
    // ignore storage errors
  }
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
