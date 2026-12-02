"use strict";

const ARCADE_DIFFICULTIES = {
  easy: { label: "Easy", pace: 1, reactionScale: 1, recovery: 1, readInterval: .20, control: 0, power: 0, attack: .80 },
  normal: { label: "Normal", pace: 1.03, reactionScale: .85, recovery: 1.10, readInterval: .17, control: .04, power: .03, attack: .78 },
  hard: { label: "Hard", pace: 1.06, reactionScale: .75, recovery: 1.65, readInterval: .10, control: .08, power: .06, attack: .76,
    shortRead: .25, shortPace: 1.45, frontCover: 2.3 },
};

// Fictional junior journey, inspired by real tournament cities. Core court physics is shared.
const CHAPTERS = [
  { scene: "club", city: "Shanghai", country: "CHINA", title: "The First Hit", rival: "Leo", tag: "CLUB TRAINING",
    intro: "School's out. Coach has saved a court for you. Every journey begins with one good rally.",
    tip: "Move with WASD or the arrow keys. Tap J to serve. Hold a shot key, then release to hit.", pace: .70, reaction: .15, color: "#c5d49f" },
  { scene: "city", city: "Shanghai", country: "CHINA", title: "Home Court", rival: "Kai", tag: "CITY JUNIORS",
    intro: "Your first city tournament. Familiar faces in the stands; a new rival across the court.",
    tip: "Recover toward the T after each shot. Good court position gives you more time.", pace: .77, reaction: .12, color: "#deb4a5" },
  { scene: "national", city: "Shanghai", country: "CHINA", title: "Beyond Home", rival: "Chen", tag: "NATIONAL JUNIORS",
    intro: "Players have travelled from all over China. Your club training is about to meet its first big test.",
    tip: "A prepared forehand or backhand near the side wall makes a tighter, stronger drive.", pace: .83, reaction: .09, color: "#c18b8c" },
  { scene: "hk", city: "Hong Kong", country: "HONG KONG, CHINA", title: "New Angles", rival: "Alex", tag: "ASIAN TOUR",
    intro: "A different city, a glass court, a quicker rhythm. Welcome to your first international junior stop.",
    tip: "Take the ball early. A volley inside the front 40% of the court gets a speed bonus.", pace: .88, reaction: .06, color: "#73babc" },
  { scene: "kl", city: "Kuala Lumpur", country: "MALAYSIA", title: "Under Pressure", rival: "Amir", tag: "ASIAN TOUR",
    intro: "Selamat datang! New friends and long rallies await at the next stop on your Asian tour.",
    tip: "Mix your lengths. A well-prepared Drop or BOAST stays low and short.", pace: .92, reaction: .04, color: "#74a88f" },
  { scene: "usjo", city: "Philadelphia", country: "UNITED STATES", title: "Across the Ocean", rival: "Jamie", tag: "USJO",
    intro: "The U.S. Junior Open. In a historic sports hall, players from around the world share the same ambition.",
    tip: "Make your movement count. Stamina recovers naturally, and both players recover after every point.", pace: .96, reaction: .02, color: "#8daacd" },
  { scene: "bjo", city: "Birmingham", country: "UNITED KINGDOM", title: "One More Point", rival: "Oliver", tag: "BJO FINAL",
    intro: "A new year, the British Junior Open. Remember that first afternoon at the club? This is your next chapter.",
    tip: "Trust your preparation. Find the space, take the chance, and play one point at a time.", pace: 1, reaction: 0, color: "#a695c9" },
];

class NickJourney {
  key = "gonick.journey.v1";
  completed = 0;
  selected = 0;
  mode = "quick";
  storageAvailable = true;

  constructor(match) {
    this.game = match;
    this.ui = Object.fromEntries(["home", "journey", "match", "start-journey", "chapter-list", "save-summary",
      "journey-progress", "match-location", "match-objective", "opponent-name", "info-dialog", "info-title",
      "info-description", "settings-content", "settings-sound", "result-journey"].map(id => [id, document.getElementById(id)]));
    this.load();
    document.getElementById("start-journey").addEventListener("click", () => this.map());
    this.arcadeDialog = document.getElementById("arcade-difficulty");
    document.getElementById("quick-match").addEventListener("click", () => {
      this.arcadeDialog.showModal();
      this.arcadeDialog.querySelector('[data-difficulty="normal"]').focus();
    });
    document.getElementById("close-difficulty").addEventListener("click", () => this.arcadeDialog.close());
    this.arcadeDialog.addEventListener("click", event => {
      const button = event.target.closest("[data-difficulty]");
      if (button) this.startQuick(button.dataset.difficulty);
      else if (event.target === this.arcadeDialog) {
        const rect = this.arcadeDialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.arcadeDialog.close();
      }
    });
    document.getElementById("journey-home").addEventListener("click", () => this.home());
    document.getElementById("match-home").addEventListener("click", () => this.home());
    this.ui["result-journey"].addEventListener("click", () => this.map());
    document.getElementById("player-profile").addEventListener("click", () => { window.location.href = "profile-designs/index.html"; });
    document.getElementById("home-settings").addEventListener("click", () => {
      this.info("Settings", "Set your game audio. Your journey is saved on this browser.");
      this.ui["settings-content"].hidden = false;
      this.syncSound();
    });
    document.getElementById("close-dialog").addEventListener("click", () => this.ui["info-dialog"].close());
    this.ui["settings-sound"].addEventListener("click", () => {
      this.game.ui.sound.click(); this.syncSound();
    });
    this.ui["chapter-list"].addEventListener("click", e => {
      const button = e.target.closest("[data-chapter]");
      if (button) this.startChapter(Number(button.dataset.chapter));
    });
    match.onMatchEnd = won => this.result(won);
    match.onMenuAction = () => {
      if (this.mode !== "story") return false;
      if (this.lastWon && this.selected === CHAPTERS.length - 1) this.map();
      else this.startChapter(this.lastWon ? this.selected + 1 : this.selected);
      return true;
    };
    const preview = Court.renderer(document.getElementById("home-court"));
    preview({ scene: "club", previewOnly: true });

    this.home();
  }

  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) || "null");
      if (saved?.version === 1 && Number.isInteger(saved.completed)) this.completed = Math.max(0, Math.min(CHAPTERS.length, saved.completed));
    } catch { this.storageAvailable = false; }
  }

  save() {
    try { localStorage.setItem(this.key, JSON.stringify({ version: 1, completed: this.completed })); }
    catch { this.storageAvailable = false; }
  }

  stop() {
    this.game.suspended = true;
    this.game.clearInput();
    this.game.remainder = 0;
    this.game.lastFrame = 0;
    this.game.sound.update(false);
  }

  screen(name) {
    for (const key of ["home", "journey", "match"]) this.ui[key].hidden = key !== name;
    document.body.dataset.screen = name;
  }

  home() {
    this.stop();
    this.screen("home");
    const next = CHAPTERS[Math.min(this.completed, CHAPTERS.length - 1)];
    document.getElementById("story-mode-detail").textContent = this.completed ? "Continue your journey · Chapter " + Math.min(this.completed+1,7) : "Take Nick from the club to the world stage.";
    this.ui["save-summary"].replaceChildren();
    this.ui["save-summary"].append(document.createTextNode("Nick · 13 · U15"));
    const detail = document.createElement("span");
    detail.textContent = this.completed === CHAPTERS.length ? "World journey complete · Replay your favourite stop" :
      "Chapter " + String(Math.min(this.completed + 1, 7)).padStart(2, "0") + " / " + next.title;
    this.ui["save-summary"].append(detail);
    if (!this.storageAvailable) detail.textContent += " · Session progress only";
    this.ui["start-journey"].focus({ preventScroll: true });
  }

  map() {
    this.stop(); this.screen("journey");
    this.ui["journey-progress"].textContent = this.completed + " / 7 CHAPTERS COMPLETE";
    this.ui["chapter-list"].replaceChildren();
    CHAPTERS.forEach((chapter, i) => {
      const locked = i > this.completed;
      const button = document.createElement("button");
      button.type = "button"; button.className = "chapter-card";
      button.dataset.chapter = i; button.dataset.state = locked ? "locked" : i < this.completed ? "complete" : "next";
      button.style.setProperty("--chapter-color", chapter.color);
      button.disabled = locked;
      for (const [className, text] of [["chapter-number", "CHAPTER " + String(i+1).padStart(2,"0")],
        ["chapter-city", chapter.city], ["chapter-country", chapter.country], ["chapter-title", chapter.title],
        ["chapter-status", locked ? "LOCKED" : i < this.completed ? "COMPLETED · REPLAY" : "PLAY CHAPTER"]]) {
        const span = document.createElement("span"); span.className = className; span.textContent = text; button.append(span);
      }
      this.ui["chapter-list"].append(button);
    });
    this.ui["chapter-list"].querySelector(`[data-chapter="${Math.min(this.completed, 6)}"]`)?.focus({ preventScroll: true });
  }

  startChapter(index) {
    if (!Number.isInteger(index) || index < 0 || index >= CHAPTERS.length || index > this.completed) return;
    this.selected = index; this.mode = "story"; this.lastWon = false;
    const chapter = CHAPTERS[index];
    this.game.scene = chapter.scene;
    this.game.botTuning = { pace: chapter.pace, reaction: chapter.reaction };
    this.startMatch(chapter.city.toUpperCase() + " / " + chapter.tag, chapter.rival, chapter.tip);
    this.game.showNotice(chapter.title, 3, "good");
    this.ui["match-objective"].textContent = chapter.intro + " " + chapter.tip;
  }

  startQuick(difficulty = "normal") {
    const tuning = ARCADE_DIFFICULTIES[difficulty];
    if (!tuning) return;
    this.arcadeDialog.close();
    this.mode = "quick"; this.game.scene = "glass"; this.game.botTuning = { ...tuning };
    this.startMatch("SHOW COURT / ARCADE · " + tuning.label.toUpperCase(), "Rival", "Hold to charge. Take an early ball in the front court for a faster volley.");
  }

  startMatch(location, rival, tip) {
    this.screen("match");
    this.game.reset(); this.game.suspended = false;
    this.game.lastFrame = 0; this.game.remainder = 0;
    this.ui["result-journey"].hidden = true;
    this.ui["match-location"].textContent = location;
    this.ui["opponent-name"].textContent = rival;
    this.ui["match-objective"].textContent = tip;
    document.getElementById("match-home").focus({ preventScroll: true });
    this.game.draw(this.game);
  }

  result(won) {
    if (this.mode !== "story") return;
    this.lastWon = won;
    if (won) { this.completed = Math.max(this.completed, this.selected + 1); this.save(); }
    const final = won && this.selected === CHAPTERS.length - 1;
    this.game.showMenu(final ? "From first hit to world stage." : won ? "Chapter complete!" : "One more try?",
      final ? "View journey" : won ? "Next chapter" : "Try again",
      `${this.game.user.score} : ${this.game.bot.score} · ${final ? "Your journey continues." : CHAPTERS[this.selected].title}`);
    this.ui["result-journey"].hidden = false;
    if (!this.storageAvailable) this.ui["match-objective"].textContent = "Progress is kept for this session. Browser storage is unavailable.";
  }

  info(title, description) {
    this.ui["info-title"].textContent = title;
    this.ui["info-description"].textContent = description;
    this.ui["settings-content"].hidden = true;
    this.ui["info-dialog"].showModal();
  }

  syncSound() { this.ui["settings-sound"].textContent = "Sound: " + (this.game.sound.muted ? "off" : "on"); }
}

const journey = new NickJourney(game);
