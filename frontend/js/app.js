/* Планер 2027 — логика приложения: цели, колесо баланса, итоги, семья. */

const state = {
  members: [],
  areas: [],
  allGoals: [],   // цели всех участников за год
  goals: [],      // цели текущего участника
  savings: [],    // копилки текущего участника
  wishes: [],     // вишлист текущего участника
  ratingsByYear: {}, // {2026: [оценки], 2027: [оценки]}
  review: null,
  reviewGoals: [], // прошлогодние цели (2026)
  memberId: null,
  areaFilter: null,
  tab: "goals",
  year: 2027,
  reviewYear: 2026,
  wheelYear: 2027,
};

function getRatings(year) {
  return state.ratingsByYear[year] || [];
}

const WISH_EMOJIS = [
  "🎁","📱","💻","🎧","⌚","👟","👗","🎮","📷","🚲","🛋️","💍","🧸","📚",
];

const SAVINGS_EMOJIS = [
  "🫙","🏝️","🚗","💻","📱","🎸","💍","🏠","✈️","🎓","🚲","📷","🎮","💎",
];

const STATUS_LABELS = { planned: "План", in_progress: "В процессе", done: "Готово" };

const MEMBER_EMOJIS = [
  "🙂","😎","🤓","🥰","😇","🤠","🦸","🧑‍🚀","🦊","🐱","🐶","🦁","🐼","🦄",
  "🐸","🐧","🦉","👦","👧","👩","👨","🧔","👵","👴","🧙","🧜","🐰",
];

const MEMBER_COLORS = [
  "#7c6cff","#ff6bcb","#4dabf7","#51cf66","#ffd43b","#ff8787",
  "#38d9a9","#ffa94d","#9775fa","#a9e34b",
];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function plural(n, forms) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
  return forms[2];
}

/* ------------------------------------------------------------ инициализация */

async function init() {
  try {
    // внутри MAX — «вход»: сервер создаёт участника «Я» для нового пользователя
    state.members = maxApp.isMAX
      ? await api.session()
      : await api.members.list();
    state.areas = await api.areas.list();
  } catch (e) {
    showToast("Сервер недоступен :(");
    return;
  }
  state.memberId = state.members[0]?.id ?? null;
  bindUI();
  maxInit();
  renderChips();
  await reloadMemberData();
}

function bindUI() {
  $$(".tab").forEach((btn) =>
    btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
  $("#fab").addEventListener("click", onFabClick);
  $("#backdrop").addEventListener("click", closeSheet);
  $("#addMemberBtn").addEventListener("click", () => openMemberSheet());
  $("#reviewForm").addEventListener("submit", onReviewSubmit);
  $("#reviewGoalForm").addEventListener("submit", onReviewGoalAdd);
  $$("#wheelYearSeg button").forEach((b) =>
    b.addEventListener("click", () => switchWheelYear(Number(b.dataset.year)))
  );
}

/* переключение года колеса баланса (2026 / 2027) */

async function switchWheelYear(year) {
  state.wheelYear = year;
  $$("#wheelYearSeg button").forEach((b) =>
    b.classList.toggle("active", Number(b.dataset.year) === year)
  );
  if (state.memberId && !state.ratingsByYear[year]) {
    try {
      state.ratingsByYear[year] = await api.ratings.list(state.memberId, year);
    } catch (e) {
      showToast(e.message);
    }
  }
  renderWheelPage();
}

function switchTab(tab) {
  state.tab = tab;
  maxApp.haptic("selection");
  $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".page").forEach((p) => p.classList.toggle("active", p.id === "page-" + tab));
  $("#fab").classList.toggle(
    "hidden",
    !(tab === "goals" || tab === "savings" || tab === "wishes")
  );
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function reloadMemberData() {
  if (!state.memberId) {
    state.allGoals = [];
    state.goals = [];
    state.savings = [];
    state.wishes = [];
    state.ratingsByYear = {};
    state.review = null;
    state.reviewGoals = [];
    renderAll();
    return;
  }
  try {
    const years = [...new Set([state.year, state.reviewYear, state.wheelYear])];
    const [allGoals, review, savings, wishes, reviewGoalsAll, ...ratingsList] = await Promise.all([
      api.goals.list({ year: state.year }),
      api.reviews.get(state.memberId, state.reviewYear),
      api.savings.list(state.memberId),
      api.wishes.list(state.memberId),
      api.goals.list({ year: state.reviewYear }),
      ...years.map((y) => api.ratings.list(state.memberId, y)),
    ]);
    state.allGoals = allGoals;
    state.goals = allGoals.filter((g) => g.member_id === state.memberId);
    state.reviewGoals = reviewGoalsAll.filter(
      (g) => g.member_id === state.memberId
    );
    state.savings = savings;
    state.wishes = wishes;
    state.ratingsByYear = Object.fromEntries(
      years.map((y, i) => [y, ratingsList[i]])
    );
    state.review = review;
  } catch (e) {
    showToast(e.message);
  }
  renderAll();
}

function renderAll() {
  renderChips();
  renderGoals();
  renderWheelPage();
  renderSavings();
  renderWishes();
  renderReview();
  renderFamily();
}

/* ------------------------------------------------------------------ чипсы */

function renderChips() {
  const box = $("#memberChips");
  if (!state.members.length) {
    box.innerHTML = `<span class="chip">👆 Добавьте участника в «Настройках»</span>`;
    return;
  }
  box.innerHTML = state.members
    .map(
      (m, i) => `
      <button class="chip ${m.id === state.memberId ? "active" : ""}"
              data-member="${m.id}" style="animation-delay:${i * 60}ms">
        <span>${m.emoji}</span>${esc(m.name)}
      </button>`
    )
    .join("");
  $$("[data-member]", box).forEach((b) =>
    b.addEventListener("click", async () => {
      state.memberId = Number(b.dataset.member);
      state.areaFilter = null;
      renderChips();
      await reloadMemberData();
    })
  );
}

/* ------------------------------------------------------------------- цели */

function onFabClick() {
  if (!state.memberId) {
    showToast("Сначала добавьте участника ⚙️");
    switchTab("settings");
    return;
  }
  if (state.tab === "savings") {
    openSavingsSheet();
    return;
  }
  if (state.tab === "wishes") {
    openWishSheet();
    return;
  }
  openGoalSheet();
}

function renderGoals() {
  renderGoalStats();
  renderAreaFilter();

  const list = $("#goalList");
  if (!state.memberId) {
    list.innerHTML = `
      <div class="empty">
        <span class="big">👨‍👩‍👧</span>
        <p>Добавьте участника, чтобы ставить цели</p>
        <button class="btn primary" style="max-width:260px;margin:0 auto"
                onclick="switchTab('settings')">Открыть «Настройки»</button>
      </div>`;
    return;
  }

  let goals = [...state.goals];
  if (state.areaFilter) goals = goals.filter((g) => g.area_id === state.areaFilter);

  const order = { in_progress: 0, planned: 1, done: 2 };
  goals.sort((a, b) => order[a.status] - order[b.status] || a.id - b.id);

  if (!goals.length) {
    list.innerHTML = `
      <div class="empty">
        <span class="big">🌱</span>
        <p>${state.areaFilter
          ? "В этой сфере пока нет целей"
          : `Целей на ${state.year} пока нет.<br>Нажми ＋ и поставь первую!`}</p>
      </div>`;
    return;
  }

  list.innerHTML = goals
    .map((g, i) => {
      const area = state.areas.find((a) => a.id === g.area_id);
      const doneSteps = g.milestones.filter((m) => m.is_done).length;
      const stepsLabel = g.milestones.length
        ? `${doneSteps}/${g.milestones.length} шагов`
        : "";
      return `
        <article class="goal-card ${g.status === "done" ? "is-done" : ""}"
                 style="--i:${i}; --area-color:${area?.color || "#7c6cff"}"
                 data-goal="${g.id}">
          <div class="goal-head">
            <span class="goal-icon">${area?.icon || "🎯"}</span>
            <div style="flex:1">
              <div class="goal-title">${esc(g.title)}</div>
              ${g.description ? `<div class="goal-desc">${esc(g.description)}</div>` : ""}
            </div>
            <span class="badge ${g.status}">${STATUS_LABELS[g.status]}</span>
          </div>
          <div class="goal-meta">
            <div class="bar"><i data-w="${g.progress}"></i></div>
            <span class="bar-label">${g.progress}% · вес ${g.weight}${stepsLabel ? " · " + stepsLabel : ""}</span>
          </div>
        </article>`;
    })
    .join("");

  // анимируем прогресс-бары после вставки
  requestAnimationFrame(() =>
    $$(".bar > i", list).forEach((el) => (el.style.width = el.dataset.w + "%"))
  );

  $$("[data-goal]", list).forEach((card) =>
    card.addEventListener("click", () => {
      const goal = state.goals.find((g) => g.id === Number(card.dataset.goal));
      if (goal) openGoalDetail(goal);
    })
  );
}

function renderGoalStats() {
  const box = $("#goalStats");
  const total = state.goals.length;
  const done = state.goals.filter((g) => g.status === "done").length;
  const avg = total
    ? Math.round(state.goals.reduce((s, g) => s + g.progress, 0) / total)
    : 0;
  box.innerHTML = `
    <div class="stat"><b>${total}</b><span>${plural(total, ["цель", "цели", "целей"])}</span></div>
    <div class="stat"><b>${done}</b><span>готово</span></div>
    <div class="stat"><b>${avg}%</b><span>прогресс</span></div>`;
}

function renderAreaFilter() {
  const box = $("#areaFilter");
  const counts = {};
  state.goals.forEach((g) => (counts[g.area_id] = (counts[g.area_id] || 0) + 1));
  box.innerHTML = `
    <button class="chip ${!state.areaFilter ? "active" : ""}" data-area="">Все</button>` +
    state.areas
      .map(
        (a, i) => `
      <button class="chip ${state.areaFilter === a.id ? "active" : ""}"
              data-area="${a.id}" style="animation-delay:${i * 40}ms">
        ${a.icon} ${esc(a.name)}${counts[a.id] ? " · " + counts[a.id] : ""}
      </button>`
      )
      .join("");
  $$("[data-area]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const id = b.dataset.area;
      state.areaFilter = id ? Number(id) : null;
      renderAreaFilter();
      renderGoals();
    })
  );
}

/* --------------------------------------------- шторка: новая цель */

function openGoalSheet() {
  openSheet(`
    <h3>Новая цель на ${state.year}</h3>
    <form id="goalForm">
      <label class="field">
        <span>Название цели</span>
        <input type="text" name="title" maxlength="200" required
               placeholder="Например: пробежать 10 км без остановки">
      </label>
      <label class="field">
        <span>Сфера жизни</span>
        <select name="area_id">
          ${state.areas
            .map((a) => `<option value="${a.id}">${a.icon} ${esc(a.name)}</option>`)
            .join("")}
        </select>
      </label>
      <label class="field">
        <span>Описание — зачем тебе эта цель?</span>
        <textarea name="description" rows="3"
                  placeholder="Каким ты увидишь результат?"></textarea>
      </label>
      <div class="field">
        <span>Вес цели в колесе баланса</span>
        <div class="weight-line">
          <input type="range" min="1" max="5" step="1" value="3" id="weightRange">
          <b id="weightValue">3</b>
        </div>
        <p class="range-hint" id="weightHint">При полном выполнении цель добавит +3.0 к сфере</p>
      </div>
      <button class="btn primary" type="submit">Сохранить цель 🎯</button>
    </form>
  `);

  const weightRange = $("#weightRange");
  weightRange.addEventListener("input", () => {
    const w = Number(weightRange.value);
    $("#weightValue").textContent = w;
    $("#weightHint").textContent =
      `При полном выполнении цель добавит +${w.toFixed(1)} к сфере`;
  });

  $("#goalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api.goals.create({
        member_id: state.memberId,
        area_id: Number(data.area_id),
        title: data.title.trim(),
        description: data.description.trim(),
        year: state.year,
        weight: Number(weightRange.value),
      });
      closeSheet();
      showToast("Цель добавлена 🎯");
      await refreshGoals();
    } catch (err) {
      showToast(err.message);
    }
  });
}

/* --------------------------------------- шторка: цель и её шаги */

function openGoalDetail(goal) {
  const area = state.areas.find((a) => a.id === goal.area_id);
  const doneSteps = goal.milestones.filter((m) => m.is_done).length;

  openSheet(`
    <div class="goal-head" style="margin-bottom:10px">
      <span class="goal-icon">${area?.icon || "🎯"}</span>
      <div>
        <div class="hint">${esc(area?.name || "")} · ${goal.year}</div>
        <h3 style="margin:2px 0 0">${esc(goal.title)}</h3>
      </div>
    </div>
    ${goal.description ? `<p class="goal-desc" style="margin-bottom:14px">${esc(goal.description)}</p>` : ""}
    <div class="segment" id="statusSegment">
      ${["planned", "in_progress", "done"]
        .map(
          (s) =>
            `<button type="button" data-status="${s}"
                     class="${goal.status === s ? "active" : ""}">${STATUS_LABELS[s]}</button>`
        )
        .join("")}
    </div>
    <div class="goal-meta" style="margin-bottom:6px">
      <div class="bar"><i data-w="${goal.progress}"></i></div>
      <span class="bar-label">${goal.progress}%</span>
    </div>
    <div class="field" style="margin-top:16px">
      <span>Прогресс — двигай по мере выполнения</span>
      <div class="rating-display" id="progressValue">${goal.progress}%</div>
      <input type="range" min="0" max="100" step="1" value="${goal.progress}" id="progressRange">
      <p class="range-hint" id="contributionHint"></p>
    </div>
    <div class="field">
      <span>Вес цели в колесе баланса</span>
      <div class="weight-line">
        <input type="range" min="1" max="5" step="1" value="${goal.weight}" id="weightRange">
        <b id="weightValue">${goal.weight}</b>
      </div>
      <p class="range-hint">Насколько выполнение цели важно для сферы</p>
    </div>
    <p class="hint" style="margin:6px 0 2px">
      Шаги: ${doneSteps} из ${goal.milestones.length}
    </p>
    <div class="milestone-list">
      ${goal.milestones
        .map(
          (m) => `
        <div class="milestone ${m.is_done ? "done" : ""}">
          <button class="check" data-toggle="${m.id}" type="button">✓</button>
          <span class="text">${esc(m.title)}${
            m.due_date ? ` <span class="date">· до ${m.due_date}</span>` : ""
          }</span>
          <button class="del" data-del="${m.id}" type="button" aria-label="Удалить шаг">✕</button>
        </div>`
        )
        .join("") || `<p class="hint">Пока нет шагов — разбей цель на части 👇</p>`}
    </div>
    <form class="milestone-add" id="milestoneForm">
      <input type="text" name="title" placeholder="Новый шаг…" maxlength="200" required>
      <input type="date" name="due_date" style="max-width:135px" title="Срок (необязательно)">
      <button class="add-btn" type="submit" aria-label="Добавить шаг">＋</button>
    </form>
    <button class="btn danger" id="deleteGoalBtn" type="button">Удалить цель</button>
  `);

  requestAnimationFrame(() => {
    const bar = $("#sheet .bar > i");
    if (bar) bar.style.width = bar.dataset.w + "%";
  });

  // ползунок прогресса: двигается в ходе выполнения цели
  const progressRange = $("#progressRange");
  const weightRange = $("#weightRange");

  const updateContribution = () => {
    const w = Number(weightRange.value);
    const p = Number(progressRange.value);
    $("#contributionHint").textContent =
      `Цель добавит +${((w * p) / 100).toFixed(1)} к сфере «${area?.name ?? ""}»`;
  };
  updateContribution();

  progressRange.addEventListener("input", () => {
    $("#progressValue").textContent = progressRange.value + "%";
    updateContribution();
  });

  progressRange.addEventListener("change", async () => {
    const wasDone = goal.status === "done";
    try {
      await api.goals.update(goal.id, { progress: Number(progressRange.value) });
      const fresh = await reloadGoal(goal.id);
      openGoalDetail(fresh);
      if (!wasDone && fresh.status === "done") {
        confetti();
        showToast("Цель достигнута! 🎉");
      }
    } catch (err) {
      showToast(err.message);
    }
  });

  weightRange.addEventListener("input", () => {
    $("#weightValue").textContent = weightRange.value;
    updateContribution();
  });

  weightRange.addEventListener("change", async () => {
    try {
      await api.goals.update(goal.id, { weight: Number(weightRange.value) });
      const fresh = await reloadGoal(goal.id);
      openGoalDetail(fresh);
    } catch (err) {
      showToast(err.message);
    }
  });

  // статус цели
  $$("#statusSegment button").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const status = btn.dataset.status;
      if (status === goal.status) return;
      try {
        const wasDone = goal.status === "done";
        const updated = await api.goals.update(goal.id, { status });
        await refreshGoals();
        openGoalDetail(updated);
        if (status === "done" && !wasDone) {
          confetti();
          showToast("Цель достигнута! 🎉");
        }
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  // отметка шага
  $$("[data-toggle]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.toggle);
      const milestone = goal.milestones.find((m) => m.id === id);
      try {
        await api.milestones.update(id, { is_done: !milestone.is_done });
        const fresh = await reloadGoal(goal.id);
        openGoalDetail(fresh);
        if (
          fresh.milestones.length &&
          fresh.milestones.every((m) => m.is_done)
        ) {
          confetti();
          showToast("Все шаги выполнены! 🔥");
        }
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  // удаление шага
  $$("[data-del]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      try {
        await api.milestones.remove(Number(btn.dataset.del));
        const fresh = await reloadGoal(goal.id);
        openGoalDetail(fresh);
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  // добавление шага
  $("#milestoneForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api.milestones.create(goal.id, {
        title: data.title.trim(),
        due_date: data.due_date || null,
      });
      const fresh = await reloadGoal(goal.id);
      openGoalDetail(fresh);
    } catch (err) {
      showToast(err.message);
    }
  });

  // удаление цели
  $("#deleteGoalBtn").addEventListener("click", async () => {
    if (!confirm(`Удалить цель «${goal.title}» и все её шаги?`)) return;
    try {
      await api.goals.remove(goal.id);
      closeSheet();
      showToast("Цель удалена");
      await refreshGoals();
    } catch (err) {
      showToast(err.message);
    }
  });
}

async function reloadGoal(goalId) {
  state.allGoals = await api.goals.list({ year: state.year });
  state.goals = state.allGoals.filter((g) => g.member_id === state.memberId);
  renderGoals();
  renderWheelPage();
  renderFamily();
  renderReviewStats();
  return state.allGoals.find((g) => g.id === goalId);
}

async function refreshGoals() {
  await reloadGoal(state.allGoals[0]?.id ?? -1);
}

/* ---------------------------------------------------------------- копилка */

const fmtMoney = (n) => new Intl.NumberFormat("ru-RU").format(n);
const fmtMoneyShort = (n) =>
  new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function renderSavings() {
  const sum = $("#savingsSummary");
  const box = $("#savingsList");

  if (!state.memberId) {
    sum.innerHTML = "";
    box.innerHTML = `
      <div class="empty">
        <span class="big">🫙</span>
        <p>Выбери участника, чтобы открыть копилку</p>
      </div>`;
    return;
  }

  const list = state.savings;
  const need = list.reduce((s, g) => s + g.target_amount, 0);
  const have = list.reduce((s, g) => s + g.saved_amount, 0);
  const left = Math.max(0, need - have);
  const pct = need ? Math.round((have * 100) / need) : 0;

  sum.innerHTML = `
    <h2>🫙 Общая копилка</h2>
    <div class="stats">
      <div class="stat money"><b>${fmtMoneyShort(need)}</b><span>нужно</span></div>
      <div class="stat money"><b>${fmtMoneyShort(have)}</b><span>сейчас</span></div>
      <div class="stat money"><b>${fmtMoneyShort(left)}</b><span>осталось</span></div>
    </div>
    <div class="goal-meta" style="margin-top:14px">
      <div class="bar"><i data-w="${pct}"></i></div>
      <span class="bar-label">${pct}%</span>
    </div>`;

  if (!list.length) {
    box.innerHTML = `
      <div class="empty">
        <span class="big">💰</span>
        <p>Копилок пока нет.<br>Нажми ＋ и создай первую — например «Отпуск» или «Новый ноутбук»</p>
      </div>`;
    return;
  }

  box.innerHTML = list.map((g, i) => savingsCardHTML(g, i)).join("");

  // банка наполняется, полоса заполняется
  requestAnimationFrame(() => {
    $$(".jar-fill", box).forEach((el) => (el.style.height = el.dataset.h + "%"));
    $$(".savings-card .bar > i", box).forEach((el) => (el.style.width = el.dataset.w + "%"));
    const sumBar = $("#savingsSummary .bar > i");
    if (sumBar) sumBar.style.width = sumBar.dataset.w + "%";
  });

  $$("[data-dep]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const g = state.savings.find((s) => s.id === Number(b.dataset.dep));
      if (g) openDepositSheet(g);
    })
  );
  $$("[data-edit]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const g = state.savings.find((s) => s.id === Number(b.dataset.edit));
      if (g) openSavingsSheet(g);
    })
  );
}

function savingsCardHTML(g, i) {
  const full = g.progress >= 100;
  return `
  <article class="savings-card" style="--i:${i}" data-savings="${g.id}">
    <div class="jar ${full ? "full" : ""}">
      <div class="jar-lid"></div>
      <div class="jar-neck"></div>
      <div class="jar-body">
        <div class="jar-fill" data-h="${g.progress}"></div>
        <div class="jar-shine"></div>
        <div class="jar-emoji">${g.emoji}</div>
      </div>
    </div>
    <div class="savings-info">
      <div class="goal-title">${esc(g.title)}</div>
      <div class="hint">${fmtMoney(g.saved_amount)} из ${fmtMoney(g.target_amount)} ₽</div>
      <div class="goal-meta">
        <div class="bar"><i data-w="${g.progress}"></i></div>
        <span class="bar-label">${g.progress}%</span>
      </div>
      <div class="hint">${full ? "🎉 Цель накоплена!" : "Осталось накопить: " + fmtMoney(g.remaining) + " ₽"}</div>
    </div>
    <div class="savings-actions">
      <button class="icon-btn" data-dep="${g.id}" type="button" aria-label="Пополнить">💰</button>
      <button class="icon-btn" data-edit="${g.id}" type="button" aria-label="Изменить">✏️</button>
    </div>
  </article>`;
}

/* шторка: новая / редактирование копилки */

function openSavingsSheet(g = null) {
  const draft = { emoji: g?.emoji || "🫙" };

  openSheet(`
    <h3>${g ? "Изменить копилку" : "Новая копилка"}</h3>
    <label class="field">
      <span>Название</span>
      <input type="text" id="svTitle" maxlength="200"
             value="${esc(g?.title || "")}" placeholder="Например: Отпуск в Сочи">
    </label>
    <div class="field">
      <span>Иконка</span>
      <div class="emoji-grid" id="svEmoji">
        ${SAVINGS_EMOJIS.map(
          (e) =>
            `<button type="button" data-emoji="${e}"
                     class="${e === draft.emoji ? "active" : ""}">${e}</button>`
        ).join("")}
      </div>
    </div>
    <label class="field">
      <span>Сколько нужно, ₽</span>
      <input type="number" id="svTarget" min="1" step="1" inputmode="numeric"
             value="${g?.target_amount ?? ""}" placeholder="Например, 150000">
    </label>
    ${
      g
        ? ""
        : `<label class="field">
      <span>Уже отложено, ₽ (можно 0)</span>
      <input type="number" id="svSaved" min="0" step="1" inputmode="numeric" value="0">
    </label>`
    }
    <button class="btn primary" id="svSave" type="button">
      ${g ? "Сохранить" : "Создать копилку 🫙"}
    </button>
    ${g ? `<button class="btn danger" id="svDelete" type="button">Удалить копилку</button>` : ""}
  `);

  $$("#svEmoji button").forEach((b) =>
    b.addEventListener("click", () => {
      draft.emoji = b.dataset.emoji;
      $$("#svEmoji button").forEach((x) => x.classList.toggle("active", x === b));
    })
  );

  $("#svSave").addEventListener("click", async () => {
    const title = $("#svTitle").value.trim();
    const target = Number($("#svTarget").value);
    if (!title) {
      showToast("Введи название");
      return;
    }
    if (!target || target < 1) {
      showToast("Введи сумму цели");
      return;
    }
    try {
      if (g) {
        await api.savings.update(g.id, {
          title,
          emoji: draft.emoji,
          target_amount: target,
        });
      } else {
        const saved = Math.max(0, Number($("#svSaved").value) || 0);
        await api.savings.create({
          member_id: state.memberId,
          title,
          emoji: draft.emoji,
          target_amount: target,
          saved_amount: saved,
        });
      }
      state.savings = await api.savings.list(state.memberId);
      closeSheet();
      renderSavings();
      showToast(g ? "Изменения сохранены" : "Копилка создана 🫙");
    } catch (err) {
      showToast(err.message);
    }
  });

  if (g) {
    $("#svDelete").addEventListener("click", async () => {
      if (!confirm(`Удалить копилку «${g.title}»?`)) return;
      try {
        await api.savings.remove(g.id);
        state.savings = await api.savings.list(state.memberId);
        closeSheet();
        renderSavings();
        showToast("Копилка удалена");
      } catch (err) {
        showToast(err.message);
      }
    });
  }
}

/* шторка: пополнение копилки */

function openDepositSheet(g) {
  openSheet(`
    <h3>💰 ${esc(g.title)}</h3>
    <p class="hint" style="margin-bottom:12px">
      Отложено ${fmtMoney(g.saved_amount)} из ${fmtMoney(g.target_amount)} ₽ ·
      осталось ${fmtMoney(g.remaining)} ₽
    </p>
    <label class="field">
      <span>Сумма пополнения, ₽</span>
      <input type="number" id="depAmount" min="1" step="1" inputmode="numeric"
             placeholder="Например, 5000">
    </label>
    <div class="chips small" style="margin-bottom:14px">
      ${[500, 1000, 3000, 5000]
        .map((a) => `<button class="chip" type="button" data-amt="${a}">+${fmtMoney(a)}</button>`)
        .join("")}
    </div>
    <button class="btn primary" id="depSave" type="button">Отложить 💰</button>
  `);

  $$("#sheet [data-amt]").forEach((b) =>
    b.addEventListener("click", () => {
      $("#depAmount").value = b.dataset.amt;
    })
  );

  $("#depSave").addEventListener("click", async () => {
    const amount = Number($("#depAmount").value);
    if (!amount || amount < 1) {
      showToast("Введи сумму");
      return;
    }
    try {
      const wasFull = g.progress >= 100;
      coinBurst($(`[data-savings="${g.id}"] .jar-body`));
      const updated = await api.savings.deposit(g.id, amount);
      state.savings = state.savings.map((s) => (s.id === updated.id ? updated : s));
      closeSheet();
      renderSavings();
      if (!wasFull && updated.progress >= 100) {
        confetti();
        showToast("Копилка полная! 🎉");
      } else {
        showToast(`Отложено ещё ${fmtMoney(amount)} ₽`);
      }
    } catch (err) {
      showToast(err.message);
    }
  });
}

/* монетки, падающие в банку */

function coinBurst(jarBody) {
  if (!jarBody) return;
  const rect = jarBody.getBoundingClientRect();
  for (let i = 0; i < 7; i++) {
    const coin = document.createElement("div");
    coin.className = "coin-drop";
    coin.textContent = "🪙";
    coin.style.left = rect.left + rect.width * (0.15 + Math.random() * 0.6) + "px";
    coin.style.top = rect.top - 46 + "px";
    coin.style.animationDelay = i * 0.07 + "s";
    document.body.appendChild(coin);
    setTimeout(() => coin.remove(), 1500);
  }
}

/* --------------------------------------------------------------- вишлист */

/* нормализует ссылку: пустую оставляет пустой, без схемы — добавляет https:// */
function normalizeLink(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : "https://" + s;
}

/* безопасная проверка, что ссылка http(s) и её можно открыть */
function safeWishLink(link) {
  try {
    const u = new URL(link);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch (_) {
    return "";
  }
}

function renderWishes() {
  const sum = $("#wishesSummary");
  const box = $("#wishList");

  if (!state.memberId) {
    sum.innerHTML = "";
    box.innerHTML = `
      <div class="empty">
        <span class="big">🎁</span>
        <p>Выбери участника, чтобы открыть вишлист</p>
      </div>`;
    return;
  }

  const list = state.wishes;
  const total = list.reduce((s, w) => s + w.price, 0);
  const bought = list.filter((w) => w.is_bought);
  const boughtSum = bought.reduce((s, w) => s + w.price, 0);
  const leftSum = Math.max(0, total - boughtSum);
  const pct = list.length ? Math.round((bought.length * 100) / list.length) : 0;

  sum.innerHTML = `
    <h2>🎁 Вишлист</h2>
    <div class="stats">
      <div class="stat money"><b>${fmtMoneyShort(total)}</b><span>всего, ₽</span></div>
      <div class="stat money"><b>${fmtMoneyShort(leftSum)}</b><span>осталось, ₽</span></div>
      <div class="stat"><b>${bought.length}/${list.length}</b><span>куплено</span></div>
    </div>
    <div class="goal-meta" style="margin-top:14px">
      <div class="bar"><i data-w="${pct}"></i></div>
      <span class="bar-label">${pct}%</span>
    </div>`;

  if (!list.length) {
    box.innerHTML = `
      <div class="empty">
        <span class="big">🎁</span>
        <p>Желаний пока нет.<br>Нажми ＋ и добавь первое — со ссылкой на товар и ценой</p>
      </div>`;
    return;
  }

  box.innerHTML = list.map((w, i) => wishCardHTML(w, i)).join("");

  requestAnimationFrame(() => {
    box.querySelectorAll(".bar > i").forEach((el) => (el.style.width = el.dataset.w + "%"));
    const sumBar = $("#wishesSummary .bar > i");
    if (sumBar) sumBar.style.width = sumBar.dataset.w + "%";
  });

  $$("[data-buy]", box).forEach((b) =>
    b.addEventListener("click", async () => {
      const w = state.wishes.find((x) => x.id === Number(b.dataset.buy));
      if (!w) return;
      try {
        const updated = await api.wishes.update(w.id, { is_bought: !w.is_bought });
        state.wishes = state.wishes.map((x) => (x.id === updated.id ? updated : x));
        state.wishes.sort((a, c) => Number(a.is_bought) - Number(c.is_bought) || a.id - c.id);
        renderWishes();
        if (updated.is_bought) {
          confetti();
          maxApp.haptic("success");
          showToast("Куплено! 🎉");
        } else {
          maxApp.haptic("light");
          showToast("Снова в списке желаний");
        }
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  $$("[data-edit]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const w = state.wishes.find((x) => x.id === Number(b.dataset.edit));
      if (w) openWishSheet(w);
    })
  );

  // внутри MAX ссылки на товар открываются через Bridge (внешний браузер)
  $$(".wish-link", box).forEach((a) =>
    a.addEventListener("click", (e) => {
      if (maxApp.isMAX) {
        e.preventDefault();
        maxApp.openLink(a.href);
      }
    })
  );
}

function wishCardHTML(w, i) {
  const href = safeWishLink(w.link);
  return `
  <article class="wish-card ${w.is_bought ? "bought" : ""}" style="--i:${i}" data-wish="${w.id}">
    <div class="wish-emoji">${w.emoji}</div>
    <div class="wish-info">
      <div class="goal-title">${esc(w.title)}</div>
      <div class="wish-price">${w.price ? fmtMoney(w.price) + " ₽" : "Цена не указана"}</div>
      ${w.note ? `<div class="hint">${esc(w.note)}</div>` : ""}
      ${
        href
          ? `<a class="wish-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">🔗 Открыть товар</a>`
          : `<span class="hint">Ссылка не указана</span>`
      }
      ${w.is_bought ? `<div class="hint">✅ Куплено</div>` : ""}
    </div>
    <div class="wish-actions">
      <button class="icon-btn ${w.is_bought ? "is-bought" : ""}" data-buy="${w.id}"
              type="button" aria-label="${w.is_bought ? "Снять отметку о покупке" : "Отметить купленным"}"
              title="${w.is_bought ? "Снять отметку" : "Отметить купленным"}">${w.is_bought ? "↩️" : "✅"}</button>
      <button class="icon-btn" data-edit="${w.id}" type="button" aria-label="Изменить">✏️</button>
    </div>
  </article>`;
}

/* шторка: новое / редактирование желания */

function openWishSheet(w = null) {
  const draft = { emoji: w?.emoji || "🎁" };

  openSheet(`
    <h3>${w ? "Изменить желание" : "Новое желание"}</h3>
    <label class="field">
      <span>На что хочешь</span>
      <input type="text" id="wsTitle" maxlength="200"
             value="${esc(w?.title || "")}" placeholder="Например: Наушники Sony">
    </label>
    <div class="field">
      <span>Иконка</span>
      <div class="emoji-grid" id="wsEmoji">
        ${WISH_EMOJIS.map(
          (e) =>
            `<button type="button" data-emoji="${e}"
                     class="${e === draft.emoji ? "active" : ""}">${e}</button>`
        ).join("")}
      </div>
    </div>
    <label class="field">
      <span>Ссылка — вставь ссылку на товар</span>
      <input type="text" id="wsLink" maxlength="2000" inputmode="url"
             value="${esc(w?.link || "")}" placeholder="https://…">
    </label>
    <label class="field">
      <span>Стоимость, ₽</span>
      <input type="number" id="wsPrice" min="0" step="1" inputmode="numeric"
             value="${w?.price ?? ""}" placeholder="Например, 10000">
    </label>
    <label class="field">
      <span>Заметка (необязательно)</span>
      <input type="text" id="wsNote" maxlength="1000"
             value="${esc(w?.note || "")}" placeholder="Например: цвет чёрный, размер L">
    </label>
    <button class="btn primary" id="wsSave" type="button">
      ${w ? "Сохранить" : "Добавить желание 🎁"}
    </button>
    ${w ? `<button class="btn danger" id="wsDelete" type="button">Удалить желание</button>` : ""}
  `);

  $$("#wsEmoji button").forEach((b) =>
    b.addEventListener("click", () => {
      draft.emoji = b.dataset.emoji;
      $$("#wsEmoji button").forEach((x) => x.classList.toggle("active", x === b));
    })
  );

  $("#wsSave").addEventListener("click", async () => {
    const title = $("#wsTitle").value.trim();
    const link = normalizeLink($("#wsLink").value);
    const priceRaw = $("#wsPrice").value.trim();
    const price = priceRaw === "" ? 0 : Number(priceRaw);
    const note = $("#wsNote").value.trim();
    if (!title) {
      showToast("Введи название");
      return;
    }
    if (link && !safeWishLink(link)) {
      showToast("Проверь ссылку на товар");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      showToast("Введи корректную стоимость");
      return;
    }
    try {
      if (w) {
        await api.wishes.update(w.id, {
          title,
          emoji: draft.emoji,
          link,
          price: Math.round(price),
          note,
        });
      } else {
        await api.wishes.create({
          member_id: state.memberId,
          title,
          emoji: draft.emoji,
          link,
          price: Math.round(price),
          note,
        });
      }
      state.wishes = await api.wishes.list(state.memberId);
      closeSheet();
      renderWishes();
      showToast(w ? "Изменения сохранены" : "Желание добавлено 🎁");
    } catch (err) {
      showToast(err.message);
    }
  });

  if (w) {
    $("#wsDelete").addEventListener("click", async () => {
      if (!confirm(`Удалить желание «${w.title}»?`)) return;
      try {
        await api.wishes.remove(w.id);
        state.wishes = await api.wishes.list(state.memberId);
        closeSheet();
        renderWishes();
        showToast("Желание удалено");
      } catch (err) {
        showToast(err.message);
      }
    });
  }
}

/* ------------------------------------------------------- колесо баланса */

function renderWheelPage() {
  const areaData = computeAreaData(state.wheelYear);

  if (!state.memberId) {
    $("#wheel").innerHTML =
      `<div class="empty"><span class="big">☸️</span><p>Выбери участника, чтобы увидеть колесо баланса</p></div>`;
    $("#wheelSummary").innerHTML = "";
    return;
  }

  const hint = $("#wheelHint");
  if (hint) {
    hint.textContent =
      `Колесо за ${state.wheelYear} год — нажми на сектор, чтобы оценить сферу от 1 до 10`;
  }

  drawWheel($("#wheel"), state.areas, areaData, openRatingSheet);

  $("#wheelSummary").innerHTML =
    `<h2>Сферы · ${state.wheelYear}</h2>` +
    state.areas
      .map((a) => {
        const d = areaData[a.id];
        const has = d.base > 0 || d.bonus > 0;
        const val = !has
          ? "—"
          : Number.isInteger(d.value)
            ? d.value
            : d.value.toFixed(1);
        const bonus =
          d.bonus > 0 ? ` <em class="bonus">+${d.bonus.toFixed(1)}</em>` : "";
        return `
        <div class="wheel-row">
          <span class="dot" style="background:${a.color}"></span>
          <span class="name">${a.icon} ${esc(a.name)}</span>
          <span class="val">${val}${bonus}</span>
        </div>`;
      })
      .join("");
}

/* Значение сферы = базовая оценка + вклад целей (вес × прогресс), максимум 10.
   Вклад целей начисляется только за плановый год (2027). */
function computeAreaData(year = state.wheelYear) {
  const ratingsByArea = Object.fromEntries(
    getRatings(year).map((r) => [r.area_id, r])
  );
  const data = {};
  for (const area of state.areas) {
    const base = ratingsByArea[area.id]?.value ?? 0;
    const bonus =
      year === state.year
        ? state.goals
            .filter((g) => g.area_id === area.id)
            .reduce((sum, g) => sum + (g.weight * g.progress) / 100, 0)
        : 0;
    data[area.id] = { base, bonus, value: Math.min(10, base + bonus) };
  }
  return data;
}

function openRatingSheet(areaId) {
  if (!state.memberId) return;
  const area = state.areas.find((a) => a.id === areaId);
  const rating = getRatings(state.wheelYear).find((r) => r.area_id === areaId);
  const value = rating?.value ?? 5;

  openSheet(`
    <h3>${area.icon} ${esc(area.name)} · ${state.wheelYear}</h3>
    <p class="hint" style="margin-bottom:4px">Базовая оценка сферы от 1 до 10. Прогресс целей в этой сфере добавляется сверху.</p>
    <div class="rating-display" id="ratingValue">${value}</div>
    <input type="range" min="1" max="10" step="1" value="${value}" id="ratingRange">
    <label class="field">
      <span>Комментарий — почему такая оценка?</span>
      <textarea id="ratingNote" rows="2"
                placeholder="Например: мало двигаюсь, хочу изменить это">${esc(rating?.note || "")}</textarea>
    </label>
    <button class="btn primary" id="ratingSave" type="button">Сохранить оценку</button>
  `);

  const display = $("#ratingValue");
  $("#ratingRange").addEventListener("input", (e) => {
    display.textContent = e.target.value;
    display.classList.remove("bump");
    void display.offsetWidth; // перезапуск анимации
    display.classList.add("bump");
  });

  $("#ratingSave").addEventListener("click", async () => {
    try {
      await api.ratings.save({
        member_id: state.memberId,
        year: state.wheelYear,
        items: [
          {
            area_id: areaId,
            value: Number($("#ratingRange").value),
            note: $("#ratingNote").value.trim(),
          },
        ],
      });
      closeSheet();
      showToast("Оценка сохранена ☸️");
      state.ratingsByYear[state.wheelYear] = await api.ratings.list(
        state.memberId,
        state.wheelYear
      );
      renderWheelPage();
      renderReviewReport(); // отчёт итогов использует оценки колеса
    } catch (err) {
      showToast(err.message);
    }
  });
}

/* ------------------------------------------------------------ итоги года */

const REVIEW_BLOCKS = [
  { title: "🏆 Достижения", textKey: "achievements", areaKey: "achievement_area_id" },
  { title: "🙏 Благодарность", textKey: "gratitude", areaKey: "gratitude_area_id" },
  { title: "📚 Уроки и выводы", textKey: "insights", areaKey: "insights_area_id" },
];

function areaOptionsHTML(selectedId) {
  return (
    `<option value="">— выбери сферу колеса —</option>` +
    state.areas
      .map(
        (a) =>
          `<option value="${a.id}"${a.id === selectedId ? " selected" : ""}>${a.icon} ${esc(a.name)}</option>`
      )
      .join("")
  );
}

function renderReview() {
  const form = $("#reviewForm");
  const r = state.review;
  $("#achievementArea").innerHTML = areaOptionsHTML(r?.achievement_area_id ?? null);
  $("#gratitudeArea").innerHTML = areaOptionsHTML(r?.gratitude_area_id ?? null);
  $("#insightsArea").innerHTML = areaOptionsHTML(r?.insights_area_id ?? null);
  form.achievements.value = r?.achievements || "";
  form.gratitude.value = r?.gratitude || "";
  form.insights.value = r?.insights || "";
  renderReviewGoals();
  renderReviewReport();
  renderReviewStats();
}

/* прошлогодние цели (2026): список с отметкой выполнения + добавление */

function renderReviewGoals() {
  const list = $("#reviewGoalsList");
  if (!list) return;

  // список сфер для добавления
  const sel = $("#reviewGoalArea");
  if (sel) {
    const prev = sel.value;
    sel.innerHTML = state.areas
      .map((a) => `<option value="${a.id}">${a.icon} ${esc(a.name)}</option>`)
      .join("");
    if (prev) sel.value = prev;
  }

  if (!state.reviewGoals.length) {
    list.innerHTML = `<p class="hint">Прошлогодних целей пока нет — добавь их ниже 👇</p>`;
    return;
  }

  list.innerHTML = state.reviewGoals
    .map((g) => {
      const area = state.areas.find((a) => a.id === g.area_id);
      const done = g.status === "done";
      return `
      <div class="milestone ${done ? "done" : ""}">
        <button class="check" data-rg-toggle="${g.id}" type="button" aria-label="Выполнено">✓</button>
        <span class="text">
          ${area ? `<span style="color:${area.color}">${area.icon}</span>` : ""}
          ${esc(g.title)}
        </span>
        <button class="del" data-rg-del="${g.id}" type="button" aria-label="Удалить">✕</button>
      </div>`;
    })
    .join("");

  $$("[data-rg-toggle]", list).forEach((btn) =>
    btn.addEventListener("click", async () => {
      const g = state.reviewGoals.find((x) => x.id === Number(btn.dataset.rgToggle));
      if (!g) return;
      try {
        const updated = await api.goals.update(g.id, {
          status: g.status === "done" ? "planned" : "done",
        });
        g.status = updated.status;
        g.progress = updated.progress;
        renderReviewGoals();
        renderReviewReport();
        renderReviewStats();
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  $$("[data-rg-del]", list).forEach((btn) =>
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.rgDel);
      try {
        await api.goals.remove(id);
        state.reviewGoals = state.reviewGoals.filter((g) => g.id !== id);
        renderReviewGoals();
        renderReviewReport();
        renderReviewStats();
        showToast("Прошлогодняя цель удалена");
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

async function onReviewGoalAdd(e) {
  e.preventDefault();
  if (!state.memberId) {
    showToast("Сначала добавьте участника в «Настройках» ⚙️");
    return;
  }
  const form = e.target;
  const title = form.title.value.trim();
  if (!title) return;
  try {
    const created = await api.goals.create({
      member_id: state.memberId,
      area_id: Number(form.area_id.value),
      title,
      year: state.reviewYear,
      status: "planned",
    });
    state.reviewGoals.push(created);
    form.title.value = "";
    renderReviewGoals();
    renderReviewReport();
    renderReviewStats();
    showToast(`Цель ${state.reviewYear} года добавлена 🎯`);
  } catch (err) {
    showToast(err.message);
  }
}

/* отчёт: выбранные в блоках сферы колеса + прошлогодние цели */
function renderReviewReport() {
  const box = $("#reviewReport");
  if (!box) return;
  const r = state.review;
  if (!r && !state.reviewGoals.length) {
    box.innerHTML = `
      <h2>📊 Отчёт</h2>
      <p class="hint" style="margin-top:8px">
        Заполни итоги ниже и сохрани — здесь появится отчёт по выбранным сферам
        колеса баланса за ${state.reviewYear} год.
      </p>`;
    return;
  }
  const areaData = computeAreaData(state.reviewYear);
  const items = r
    ? REVIEW_BLOCKS.map((b) => {
        const area = state.areas.find((a) => a.id === r[b.areaKey]);
        const text = (r[b.textKey] || "").trim();
        if (!area && !text) return "";
        let head;
        if (area) {
          const d = areaData[area.id];
          const score =
            d && d.value > 0
              ? `<span class="report-score" style="color:${area.color}">${
                  Number.isInteger(d.value) ? d.value : d.value.toFixed(1)
                }/10</span>`
              : "";
          head = `<span class="report-area">${area.icon} ${esc(area.name)}</span>${score}`;
        } else {
          head = `<span class="report-area-empty">сфера не выбрана</span>`;
        }
        return `
      <div class="report-item">
        <div class="report-head">
          <span class="report-title">${b.title}</span>${head}
        </div>
        ${
          text
            ? `<p class="report-text">${esc(text)}</p>`
            : `<p class="hint">Текст не заполнен</p>`
        }
      </div>`;
      }).join("")
    : "";

  // прошлогодние цели: сколько выполнено и список
  let goalsItem = "";
  if (state.reviewGoals.length) {
    const doneCount = state.reviewGoals.filter(
      (g) => g.status === "done"
    ).length;
    goalsItem = `
      <div class="report-item">
        <div class="report-head">
          <span class="report-title">🎯 Цели ${state.reviewYear} года</span>
          <span class="report-score" style="color:var(--green)">
            ${doneCount} из ${state.reviewGoals.length} выполнено
          </span>
        </div>
        ${state.reviewGoals
          .map((g) => {
            const area = state.areas.find((a) => a.id === g.area_id);
            const done = g.status === "done";
            return `<p class="report-text" style="margin-top:4px">
              ${done ? "✅" : "⬜"}
              ${area ? `<span style="color:${area.color}">${area.icon}</span> ` : ""}
              ${esc(g.title)}
              ${area ? `<span class="hint">· ${esc(area.name)}</span>` : ""}
            </p>`;
          })
          .join("")}
      </div>`;
  }

  box.innerHTML =
    `<h2>📊 Отчёт по итогам ${state.reviewYear}</h2>` +
    (items + goalsItem ||
      `<p class="hint" style="margin-top:8px">Пока пусто — заполни итоги ниже.</p>`);
}

function renderReviewStats() {
  const box = $("#reviewStats");
  if (!box) return;
  const total = state.goals.length;
  const done = state.goals.filter((g) => g.status === "done").length;
  const rgTotal = state.reviewGoals.length;
  const rgDone = state.reviewGoals.filter((g) => g.status === "done").length;
  const rated = getRatings(state.reviewYear).filter((r) => r.value > 0);
  const avg = rated.length
    ? (rated.reduce((s, r) => s + r.value, 0) / rated.length).toFixed(1)
    : null;
  box.innerHTML = `
    <p class="hint" style="margin-top:10px">
      В плане ${state.year}: <b style="color:var(--text)">${total}</b>
      ${plural(total, ["цель", "цели", "целей"])} · уже готово:
      <b style="color:var(--green)">${done}</b>
    </p>
    ${
      rgTotal
        ? `<p class="hint" style="margin-top:6px">Итоги ${state.reviewYear}: <b style="color:var(--text)">${rgTotal}</b>
           ${plural(rgTotal, ["цель", "цели", "целей"])} · выполнено:
           <b style="color:var(--green)">${rgDone}</b></p>`
        : ""
    }
    ${
      avg
        ? `<p class="hint" style="margin-top:6px">Колесо баланса за ${state.reviewYear}: средний балл
           <b style="color:var(--text)">${avg}</b> из 10</p>`
        : `<p class="hint" style="margin-top:6px">Оцени сферы в колесе баланса за ${state.reviewYear}
           — они лягут в основу итогов.</p>`
    }`;
}

async function onReviewSubmit(e) {
  e.preventDefault();
  if (!state.memberId) {
    showToast("Сначала добавьте участника в «Настройках» ⚙️");
    return;
  }
  const form = e.target;
  const areaVal = (id) => {
    const v = $(id).value;
    return v ? Number(v) : null;
  };
  try {
    state.review = await api.reviews.save({
      member_id: state.memberId,
      year: state.reviewYear,
      achievements: form.achievements.value.trim(),
      gratitude: form.gratitude.value.trim(),
      insights: form.insights.value.trim(),
      achievement_area_id: areaVal("#achievementArea"),
      gratitude_area_id: areaVal("#gratitudeArea"),
      insights_area_id: areaVal("#insightsArea"),
    });
    renderReview();
    showToast("Итоги года сохранены 📔");
  } catch (err) {
    showToast(err.message);
  }
}

/* --------------------------------------------------------------- настройки */

function renderFamily() {
  const box = $("#memberList");
  if (!state.members.length) {
    box.innerHTML = `<p class="hint" style="margin-top:10px">Пока никого нет — добавьте первого участника 👇</p>`;
    return;
  }
  box.innerHTML = state.members
    .map((m, i) => {
      const goals = state.allGoals.filter((g) => g.member_id === m.id);
      const done = goals.filter((g) => g.status === "done").length;
      return `
      <div class="member-card" style="animation-delay:${i * 70}ms">
        <div class="avatar" style="background:${m.color}33;border:2px solid ${m.color}">${m.emoji}</div>
        <div class="member-info">
          <b>${esc(m.name)}</b>
          <span>${goals.length} ${plural(goals.length, ["цель", "цели", "целей"])} · готово ${done}</span>
        </div>
        <div class="member-actions">
          <button class="icon-btn" data-edit="${m.id}" type="button" aria-label="Изменить">✏️</button>
          <button class="icon-btn" data-del="${m.id}" type="button" aria-label="Удалить">🗑️</button>
        </div>
      </div>`;
    })
    .join("");

  $$("[data-edit]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const member = state.members.find((m) => m.id === Number(b.dataset.edit));
      if (member) openMemberSheet(member);
    })
  );

  $$("[data-del]", box).forEach((b) =>
    b.addEventListener("click", async () => {
      const id = Number(b.dataset.del);
      const member = state.members.find((m) => m.id === id);
      if (!confirm(`Удалить участника «${member.name}»? Все его цели тоже удалятся.`))
        return;
      try {
        await api.members.remove(id);
        state.members = await api.members.list();
        if (state.memberId === id) {
          state.memberId = state.members[0]?.id ?? null;
          state.areaFilter = null;
        }
        renderChips();
        await reloadMemberData();
        showToast("Участник удалён");
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function openMemberSheet(member = null) {
  const draft = {
    emoji: member?.emoji || "🙂",
    color: member?.color || MEMBER_COLORS[0],
  };

  openSheet(`
    <h3>${member ? "Изменить участника" : "Новый участник"}</h3>
    <label class="field">
      <span>Имя</span>
      <input type="text" id="memberName" maxlength="80"
             value="${esc(member?.name || "")}" placeholder="Например: Маша">
    </label>
    <div class="field">
      <span>Аватар</span>
      <div class="emoji-grid" id="emojiGrid">
        ${MEMBER_EMOJIS.map(
          (e) =>
            `<button type="button" data-emoji="${e}"
                     class="${e === draft.emoji ? "active" : ""}">${e}</button>`
        ).join("")}
      </div>
    </div>
    <div class="field">
      <span>Цвет</span>
      <div class="color-row" id="colorRow">
        ${MEMBER_COLORS.map(
          (c) =>
            `<button type="button" class="color-swatch ${c === draft.color ? "active" : ""}"
                     data-color="${c}" style="background:${c}" aria-label="Цвет ${c}"></button>`
        ).join("")}
      </div>
    </div>
    <button class="btn primary" id="memberSave" type="button">Сохранить</button>
  `);

  $$("#emojiGrid button").forEach((b) =>
    b.addEventListener("click", () => {
      draft.emoji = b.dataset.emoji;
      $$("#emojiGrid button").forEach((x) => x.classList.toggle("active", x === b));
    })
  );

  $$("#colorRow .color-swatch").forEach((b) =>
    b.addEventListener("click", () => {
      draft.color = b.dataset.color;
      $$("#colorRow .color-swatch").forEach((x) =>
        x.classList.toggle("active", x === b)
      );
    })
  );

  $("#memberSave").addEventListener("click", async () => {
    const name = $("#memberName").value.trim();
    if (!name) {
      showToast("Введи имя участника");
      return;
    }
    try {
      if (member) {
        await api.members.update(member.id, {
          name,
          emoji: draft.emoji,
          color: draft.color,
        });
      } else {
        const created = await api.members.create({
          name,
          emoji: draft.emoji,
          color: draft.color,
        });
        state.memberId = created.id; // новый участник становится текущим
      }
      state.members = await api.members.list();
      closeSheet();
      showToast(member ? "Изменения сохранены" : `Добро пожаловать, ${name}! 🎉`);
      renderChips();
      await reloadMemberData();
    } catch (err) {
      showToast(err.message);
    }
  });
}

/* --------------------------------------------------- шторка, тост, конфетти */

function openSheet(html) {
  const sheet = $("#sheet");
  sheet.innerHTML = `<div class="sheet-grip"></div>${html}`;
  sheet.scrollTop = 0;
  requestAnimationFrame(() => {
    sheet.classList.add("open");
    $("#backdrop").classList.add("show");
    document.body.classList.add("locked");
    maxBack(true);
  });
}

function closeSheet() {
  $("#sheet").classList.remove("open");
  $("#backdrop").classList.remove("show");
  document.body.classList.remove("locked");
  maxBack(false);
}

let toastTimer;
function showToast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
}

function confetti() {
  const colors = ["#7c6cff", "#ff6bcb", "#4dabf7", "#51cf66", "#ffd43b", "#ff8787"];
  for (let i = 0; i < 55; i++) {
    const c = document.createElement("div");
    c.className = "confetti";
    c.style.left = Math.random() * 100 + "vw";
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = 1.6 + Math.random() * 1.5 + "s";
    c.style.animationDelay = Math.random() * 0.4 + "s";
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 3600);
  }
}

/* ------------------------------------------------- сезоны, погода, тема */

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function currentSeason() {
  const m = new Date().getMonth() + 1;
  if (m === 12 || m <= 2) return "winter";
  if (m <= 5) return "spring";
  if (m <= 8) return "summer";
  return "autumn";
}

const SEASONS = {
  winter: { label: "Зима", icon: "❄️" },
  spring: { label: "Весна", icon: "🌸" },
  summer: { label: "Лето", icon: "☀️" },
  autumn: { label: "Осень", icon: "🍂" },
};

/* снег */

function renderSnow() {
  const box = $(".snow");
  box.innerHTML = "";
  const snowOff = localStorage.getItem("planner_snow_off") === "1";
  const weatherOff = localStorage.getItem("planner_weather_off") === "1";
  if (snowOff || weatherOff || reducedMotion || currentSeason() !== "winter")
    return;
  const count = window.innerWidth < 700 ? 38 : 64;
  for (let i = 0; i < count; i++) {
    const flake = document.createElement("span");
    const size = 2 + Math.random() * 5; // 2–7 px
    flake.style.left = Math.random() * 100 + "vw";
    flake.style.width = flake.style.height = size.toFixed(1) + "px";
    flake.style.setProperty("--o", (0.3 + Math.random() * 0.6).toFixed(2));
    flake.style.setProperty(
      "--sway",
      (Math.random() * 140 - 70).toFixed(0) + "px"
    );
    flake.style.animationDuration = (6 + Math.random() * 9).toFixed(1) + "s";
    flake.style.animationDelay = (-Math.random() * 15).toFixed(1) + "s";
    box.appendChild(flake);
  }
}

/* лепестки весной */

function renderPetals() {
  const box = $(".weather");
  const count = window.innerWidth < 700 ? 16 : 26;
  for (let i = 0; i < count; i++) {
    const p = document.createElement("span");
    p.className = "petal";
    p.style.left = Math.random() * 100 + "vw";
    p.style.setProperty("--sway", (Math.random() * 160 - 80).toFixed(0) + "px");
    p.style.animationDuration = (7 + Math.random() * 8).toFixed(1) + "s";
    p.style.animationDelay = (-Math.random() * 15).toFixed(1) + "s";
    const scale = 0.7 + Math.random() * 0.7;
    p.style.transform = `scale(${scale.toFixed(2)})`;
    box.appendChild(p);
  }
}

/* жёлтые листья осенью */

function renderLeaves() {
  const box = $(".weather");
  const emojis = ["🍂", "🍁", "🍃"];
  const count = window.innerWidth < 700 ? 14 : 22;
  for (let i = 0; i < count; i++) {
    const leaf = document.createElement("span");
    leaf.className = "leaf";
    leaf.textContent = emojis[i % emojis.length];
    leaf.style.left = Math.random() * 100 + "vw";
    leaf.style.fontSize = (14 + Math.random() * 12).toFixed(0) + "px";
    leaf.style.setProperty("--sway", (Math.random() * 180 - 90).toFixed(0) + "px");
    leaf.style.setProperty("--spin", (Math.random() > 0.5 ? 1 : -1) * (180 + Math.random() * 360) + "deg");
    leaf.style.animationDuration = (6 + Math.random() * 7).toFixed(1) + "s";
    leaf.style.animationDelay = (-Math.random() * 13).toFixed(1) + "s";
    box.appendChild(leaf);
  }
}

/* солнце летом */

function renderSun() {
  const box = $(".weather");
  const sun = document.createElement("div");
  sun.className = "sun";
  sun.innerHTML = `<div class="sun-core"></div><div class="sun-rays"></div>`;
  box.appendChild(sun);
}

function renderWeather() {
  const box = $(".weather");
  box.innerHTML = "";
  const weatherOff = localStorage.getItem("planner_weather_off") === "1";
  if (reducedMotion || weatherOff) return;
  const season = currentSeason();
  if (season === "spring") renderPetals();
  else if (season === "summer") renderSun();
  else if (season === "autumn") renderLeaves();
  renderSnow();
}

/* ёлки с гирляндами — только зимой */

function renderTrees() {
  const trees = $("#trees");
  if (!trees) return;
  trees.style.display =
    currentSeason() === "winter" ? "" : "none";
}

/* тема */

function applyTheme(theme) {
  document.body.classList.toggle("light", theme === "light");
  localStorage.setItem("planner_theme", theme);
  $$("#themeSeg button").forEach((b) =>
    b.classList.toggle("active", b.dataset.theme === theme)
  );
}

function initSettings() {
  // подпись сезона
  const season = currentSeason();
  $("#seasonLabel").textContent = SEASONS[season].label;
  $("#seasonIcon").textContent = SEASONS[season].icon;

  // общий переключатель сезонной анимации
  const weatherSwitch = $("#weatherSwitch");
  weatherSwitch.checked = localStorage.getItem("planner_weather_off") !== "1";
  weatherSwitch.addEventListener("change", () => {
    localStorage.setItem(
      "planner_weather_off",
      weatherSwitch.checked ? "0" : "1"
    );
    renderWeather();
    showToast(
      weatherSwitch.checked
        ? `Сезонная анимация включена ${SEASONS[currentSeason()].icon}`
        : "Сезонная анимация выключена"
    );
  });

  // переключатель снега
  const snowSwitch = $("#snowSwitch");
  snowSwitch.checked = localStorage.getItem("planner_snow_off") !== "1";
  snowSwitch.addEventListener("change", () => {
    localStorage.setItem("planner_snow_off", snowSwitch.checked ? "0" : "1");
    renderSnow();
    showToast(snowSwitch.checked ? "Снег включён ❄️" : "Снег выключен");
  });

  // переключатель темы
  applyTheme(localStorage.getItem("planner_theme") || "dark");
  $$("#themeSeg button").forEach((b) =>
    b.addEventListener("click", () => {
      applyTheme(b.dataset.theme);
      showToast(b.dataset.theme === "light" ? "Светлая тема ☀️" : "Тёмная тема 🌙");
    })
  );
}

/* ------------------------------------------------------------------ старт */

initSettings();
renderWeather();
renderTrees();
init();