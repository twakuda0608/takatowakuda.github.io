const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

const includeDateEl = document.getElementById("includeDate");
const dateInputsRow = document.getElementById("dateInputsRow");
const inputYear = document.getElementById("inputYear");
const inputMonth = document.getElementById("inputMonth");
const inputDay = document.getElementById("inputDay");
const inputHour = document.getElementById("inputHour");
const inputMinute = document.getElementById("inputMinute");

const calBtn = document.getElementById("calBtn");
const hiddenDate = document.getElementById("hiddenDate");
const timePickerBtn = document.getElementById("timePickerBtn");
const hiddenTime = document.getElementById("hiddenTime");

const nowBtn = document.getElementById("nowBtn");
const resetBtn = document.getElementById("resetBtn");
const dirButtons = document.querySelectorAll(".dir-btn");
const deltaHoursEl = document.getElementById("deltaHours");
const deltaMinutesEl = document.getElementById("deltaMinutes");
const quickButtons = document.querySelectorAll(".quick-btn");

const dayDiffBadge = document.getElementById("dayDiffBadge");
const resultBody = document.getElementById("resultBody");
const resultDateEl = document.getElementById("resultDate");
const resultTimeEl = document.getElementById("resultTime");
const resultErrorEl = document.getElementById("resultError");
const useResultBtn = document.getElementById("useResultBtn");
const copyBtn = document.getElementById("copyBtn");

let direction = "after";
let lastValidResult = null;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function parseIntOrZero(el) {
  const val = parseInt(el.value, 10);
  return Number.isNaN(val) ? 0 : val;
}

function setBaseNow() {
  const now = new Date();
  inputYear.value = now.getFullYear();
  inputMonth.value = now.getMonth() + 1;
  inputDay.value = now.getDate();
  inputHour.value = now.getHours();
  inputMinute.value = pad2(now.getMinutes());
  syncPickers();
  calculate();
}

function syncPickers() {
  const y = parseInt(inputYear.value, 10);
  const m = parseInt(inputMonth.value, 10);
  const d = parseInt(inputDay.value, 10);
  if (y >= 1900 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    hiddenDate.value = `${y}-${pad2(m)}-${pad2(d)}`;
  }

  const h = parseIntOrZero(inputHour);
  const min = parseIntOrZero(inputMinute);
  if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
    hiddenTime.value = `${pad2(h)}:${pad2(min)}`;
  }
}

function formatDayDiffLabel(diff) {
  if (diff === 0) return "";
  if (diff === 1) return "翌日";
  if (diff === -1) return "前日";
  if (diff > 1) return `${diff}日後`;
  return `${Math.abs(diff)}日前`;
}

function showError(msg) {
  lastValidResult = null;
  resultBody.hidden = true;
  resultErrorEl.hidden = false;
  resultErrorEl.textContent = msg;
  dayDiffBadge.hidden = true;
  useResultBtn.disabled = true;
  copyBtn.disabled = true;
}

function calculate() {
  const baseHour = parseIntOrZero(inputHour);
  const baseMinute = parseIntOrZero(inputMinute);

  if (baseHour < 0 || baseHour > 23 || baseMinute < 0 || baseMinute > 59) {
    showError("時刻は 0〜23時 / 0〜59分 の範囲で入力してください");
    return;
  }

  const dHours = Math.max(0, parseIntOrZero(deltaHoursEl));
  const dMinutes = Math.max(0, parseIntOrZero(deltaMinutesEl));
  const absDeltaMinutes = dHours * 60 + dMinutes;
  const signedDelta = direction === "after" ? absDeltaMinutes : -absDeltaMinutes;

  const withDate = includeDateEl.checked;
  let dayDiff = 0;
  let resYear = 0;
  let resMonth = 0;
  let resDay = 0;
  let resWeekday = "";
  let resHour = 0;
  let resMinute = 0;

  if (withDate) {
    const y = parseInt(inputYear.value, 10);
    const m = parseInt(inputMonth.value, 10);
    const d = parseInt(inputDay.value, 10);

    const baseDate = new Date(y, m - 1, d, baseHour, baseMinute, 0, 0);
    if (
      Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d) ||
      y < 1900 || y > 2099 ||
      baseDate.getFullYear() !== y ||
      baseDate.getMonth() !== m - 1 ||
      baseDate.getDate() !== d
    ) {
      showError("有効な年月日（1900〜2099年）を入力してください");
      return;
    }

    const resDate = new Date(baseDate.getTime() + signedDelta * 60 * 1000);
    resYear = resDate.getFullYear();
    resMonth = resDate.getMonth() + 1;
    resDay = resDate.getDate();
    resWeekday = WEEKDAYS[resDate.getDay()];
    resHour = resDate.getHours();
    resMinute = resDate.getMinutes();

    dayDiff = Math.round(
      (Date.UTC(resYear, resMonth - 1, resDay) - Date.UTC(y, m - 1, d)) / 86400000
    );
  } else {
    const baseTotal = baseHour * 60 + baseMinute;
    const resTotal = baseTotal + signedDelta;
    dayDiff = Math.floor(resTotal / 1440);
    const modMinutes = ((resTotal % 1440) + 1440) % 1440;
    resHour = Math.floor(modMinutes / 60);
    resMinute = modMinutes % 60;
  }

  resultBody.hidden = false;
  resultErrorEl.hidden = true;
  useResultBtn.disabled = false;
  copyBtn.disabled = false;

  const timeStr = `${pad2(resHour)}:${pad2(resMinute)}`;
  resultTimeEl.textContent = timeStr;

  if (withDate) {
    resultDateEl.hidden = false;
    resultDateEl.textContent = `${resYear}年${resMonth}月${resDay}日（${resWeekday}）`;
  } else {
    resultDateEl.hidden = true;
  }

  const diffLabel = formatDayDiffLabel(dayDiff);
  if (diffLabel) {
    dayDiffBadge.hidden = false;
    dayDiffBadge.textContent = diffLabel;
    dayDiffBadge.classList.toggle("is-past", dayDiff < 0);
  } else {
    dayDiffBadge.hidden = true;
  }

  lastValidResult = {
    withDate,
    year: resYear,
    month: resMonth,
    day: resDay,
    weekday: resWeekday,
    hour: resHour,
    minute: resMinute,
    dayDiff,
    copyText: withDate
      ? `${resYear}/${pad2(resMonth)}/${pad2(resDay)} (${resWeekday}) ${timeStr}`
      : (diffLabel ? `${diffLabel.split(" ")[0]} ${timeStr}` : timeStr)
  };
}

includeDateEl.addEventListener("change", () => {
  const checked = includeDateEl.checked;
  dateInputsRow.hidden = !checked;
  if (checked && (!inputYear.value || !inputMonth.value || !inputDay.value)) {
    const now = new Date();
    inputYear.value = now.getFullYear();
    inputMonth.value = now.getMonth() + 1;
    inputDay.value = now.getDate();
  }
  syncPickers();
  calculate();
});

[inputYear, inputMonth, inputDay, inputHour, inputMinute, deltaHoursEl, deltaMinutesEl].forEach((el) => {
  el.addEventListener("input", () => {
    syncPickers();
    calculate();
  });
  el.addEventListener("focus", () => el.select());
});

inputMinute.addEventListener("blur", () => {
  const min = parseInt(inputMinute.value, 10);
  if (!Number.isNaN(min) && min >= 0 && min <= 59) {
    inputMinute.value = pad2(min);
  }
});

calBtn.addEventListener("click", () => {
  syncPickers();
  if (typeof hiddenDate.showPicker === "function") {
    hiddenDate.showPicker();
  } else {
    hiddenDate.click();
  }
});

hiddenDate.addEventListener("change", () => {
  if (!hiddenDate.value) return;
  const [y, m, d] = hiddenDate.value.split("-").map(Number);
  inputYear.value = y;
  inputMonth.value = m;
  inputDay.value = d;
  calculate();
});

timePickerBtn.addEventListener("click", () => {
  syncPickers();
  if (typeof hiddenTime.showPicker === "function") {
    hiddenTime.showPicker();
  } else {
    hiddenTime.click();
  }
});

hiddenTime.addEventListener("change", () => {
  if (!hiddenTime.value) return;
  const [h, min] = hiddenTime.value.split(":").map(Number);
  inputHour.value = h;
  inputMinute.value = pad2(min);
  calculate();
});

nowBtn.addEventListener("click", setBaseNow);

resetBtn.addEventListener("click", () => {
  deltaHoursEl.value = 0;
  deltaMinutesEl.value = 0;
  calculate();
});

dirButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    direction = btn.dataset.dir;
    dirButtons.forEach((b) => {
      const active = b === btn;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    calculate();
  });
});

quickButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const addMin = parseInt(btn.dataset.addMin, 10);
    const currentTotal =
      Math.max(0, parseIntOrZero(deltaHoursEl)) * 60 +
      Math.max(0, parseIntOrZero(deltaMinutesEl));
    const nextTotal = Math.max(0, currentTotal + addMin);
    deltaHoursEl.value = Math.floor(nextTotal / 60);
    deltaMinutesEl.value = nextTotal % 60;
    calculate();
  });
});

useResultBtn.addEventListener("click", () => {
  if (!lastValidResult) return;
  if (lastValidResult.withDate) {
    inputYear.value = lastValidResult.year;
    inputMonth.value = lastValidResult.month;
    inputDay.value = lastValidResult.day;
  }
  inputHour.value = lastValidResult.hour;
  inputMinute.value = pad2(lastValidResult.minute);
  syncPickers();
  calculate();
  if (typeof window.showToast === "function") {
    window.showToast("結果を基準に設定しました", "info");
  }
});

copyBtn.addEventListener("click", async () => {
  if (!lastValidResult) return;
  try {
    await navigator.clipboard.writeText(lastValidResult.copyText);
    if (typeof window.showToast === "function") {
      window.showToast(`コピーしました: ${lastValidResult.copyText}`, "success");
    }
  } catch {
    if (typeof window.showToast === "function") {
      window.showToast("コピーに失敗しました", "error");
    }
  }
});

function setBaseDefault() {
  const now = new Date();
  inputYear.value = now.getFullYear();
  inputMonth.value = now.getMonth() + 1;
  inputDay.value = now.getDate();
  inputHour.value = 0;
  inputMinute.value = "00";
  syncPickers();
  calculate();
}

setBaseDefault();
