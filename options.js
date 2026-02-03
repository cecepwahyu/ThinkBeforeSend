const rulesEl = document.getElementById("rules");
const saveBtn = document.getElementById("save");
const savedEl = document.getElementById("saved");
const confirmEverywhereEl = document.getElementById("confirmEverywhere");

async function load() {
  const data = await chrome.storage.sync.get({
    rulesText: "",
    confirmEverywhere: false
  });
  rulesEl.value = data.rulesText || "";
  confirmEverywhereEl.checked = !!data.confirmEverywhere;
}

async function save() {
  await chrome.storage.sync.set({
    rulesText: rulesEl.value || "",
    confirmEverywhere: !!confirmEverywhereEl.checked
  });
  savedEl.style.display = "inline";
  setTimeout(() => (savedEl.style.display = "none"), 1200);
}

saveBtn.addEventListener("click", save);
load();