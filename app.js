
import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import {
  getFirestore, collection, addDoc, query, where, orderBy, onSnapshot,
  setDoc, doc
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import {
  getStorage, ref, uploadBytes, getDownloadURL
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-storage.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

const $ = (id) => document.getElementById(id);
const today = new Date().toISOString().slice(0,10);
let currentUser = null;
let incomeEntries = [];
let expenseEntries = [];
let bills = [];
let monthlyGoal = 0;
let overviewChart = null;
let categoryChart = null;
let deferredPrompt = null;

["incomeDate","expenseDate","billDate"].forEach(id => { const el=$(id); if(el) el.value=today; });

document.querySelectorAll(".tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(x => x.classList.remove("active"));
    btn.classList.add("active");
    $(btn.dataset.tab).classList.add("active");
  });
});

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); deferredPrompt = e; $("installBtn").hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $("installBtn").hidden = true;
});

$("registerBtn").addEventListener("click", async () => {
  try {
    await createUserWithEmailAndPassword(auth, $("email").value.trim(), $("password").value);
  } catch (e) { alert("Hesap oluşturulamadı: " + e.message); }
});
$("loginBtn").addEventListener("click", async () => {
  try {
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value);
  } catch (e) { alert("Giriş yapılamadı: " + e.message); }
});
$("logoutBtn").addEventListener("click", async () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  $("authScreen").hidden = !!user;
  $("appScreen").hidden = !user;
  $("logoutBtn").hidden = !user;
  if (user) {
    subscribeAll();
  }
});

$("incomeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try{
    await addDoc(collection(db, "income"), {
      uid: currentUser.uid,
      date: $("incomeDate").value,
      hour: Number($("incomeHour").value),
      minute: Number($("incomeMinute").value),
      amount: Number($("incomeAmount").value),
      note: $("incomeNote").value.trim(),
      createdAt: Date.now()
    });
    e.target.reset(); $("incomeDate").value = today;
  }catch(err){ alert("Gelir kaydedilemedi: " + err.message); }
});

$("expenseForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try{
    let receiptUrl = "";
    const file = $("expenseReceipt").files[0];
    if (file) {
      const fileRef = ref(storage, `receipts/${currentUser.uid}/${Date.now()}_${file.name}`);
      await uploadBytes(fileRef, file);
      receiptUrl = await getDownloadURL(fileRef);
    }
    await addDoc(collection(db, "expenses"), {
      uid: currentUser.uid,
      date: $("expenseDate").value,
      category: $("expenseCategory").value,
      amount: Number($("expenseAmount").value),
      note: $("expenseNote").value.trim(),
      receiptUrl,
      createdAt: Date.now()
    });
    e.target.reset(); $("expenseDate").value = today;
  }catch(err){ alert("Gider kaydedilemedi: " + err.message); }
});

$("billForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try{
    await addDoc(collection(db, "bills"), {
      uid: currentUser.uid,
      name: $("billName").value.trim(),
      date: $("billDate").value,
      amount: Number($("billAmount").value),
      createdAt: Date.now()
    });
    e.target.reset(); $("billDate").value = today;
  }catch(err){ alert("Fatura kaydedilemedi: " + err.message); }
});

$("goalForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try{
    await setDoc(doc(db, "goals", currentUser.uid), {
      uid: currentUser.uid,
      amount: Number($("goalInput").value || 0),
      updatedAt: Date.now()
    });
  }catch(err){ alert("Hedef kaydedilemedi: " + err.message); }
});

$("notifyBtn").addEventListener("click", async () => {
  if (!("Notification" in window)) return alert("Bu tarayıcı bildirim desteklemiyor.");
  const permission = await Notification.requestPermission();
  alert(permission === "granted" ? "Bildirim izni verildi." : "Bildirim izni verilmedi.");
});
$("checkBillsBtn").addEventListener("click", checkUpcomingBills);
$("exportIncomeBtn").addEventListener("click", () => exportCSV("gelirler.csv", incomeEntries, ["date","hour","minute","amount","note"]));
$("exportExpenseBtn").addEventListener("click", () => exportCSV("giderler.csv", expenseEntries, ["date","category","amount","note","receiptUrl"]));
$("exportAllBtn").addEventListener("click", exportAll);

function subscribeAll(){
  const qIncome = query(collection(db, "income"), where("uid", "==", currentUser.uid), orderBy("createdAt", "desc"));
  onSnapshot(qIncome, snap => { incomeEntries = snap.docs.map(d => ({id:d.id, ...d.data()})); render(); });

  const qExpense = query(collection(db, "expenses"), where("uid", "==", currentUser.uid), orderBy("createdAt", "desc"));
  onSnapshot(qExpense, snap => { expenseEntries = snap.docs.map(d => ({id:d.id, ...d.data()})); render(); });

  const qBills = query(collection(db, "bills"), where("uid", "==", currentUser.uid), orderBy("createdAt", "desc"));
  onSnapshot(qBills, snap => { bills = snap.docs.map(d => ({id:d.id, ...d.data()})); render(); });

  onSnapshot(doc(db, "goals", currentUser.uid), snap => {
    monthlyGoal = snap.exists() ? Number(snap.data().amount || 0) : 0;
    $("goalInput").value = monthlyGoal || "";
    render();
  });
}

function currency(v){ return "₺" + Number(v || 0).toLocaleString("tr-TR", {maximumFractionDigits:2}); }
function sameMonth(dateString){ const d = new Date(dateString); const n = new Date(); return d.getMonth()===n.getMonth() && d.getFullYear()===n.getFullYear(); }
function sameDay(dateString){ return dateString === new Date().toISOString().slice(0,10); }

function groupedDailyIncome(entries){
  const groups = {};
  entries.forEach(x => groups[x.date] = (groups[x.date] || 0) + Number(x.amount || 0));
  return Object.entries(groups).sort((a,b)=>b[0].localeCompare(a[0]));
}

function render(){
  if (!currentUser) return;
  const todayIncome = incomeEntries.filter(x=>sameDay(x.date)).reduce((a,b)=>a+Number(b.amount||0),0);
  const todayExpense = expenseEntries.filter(x=>sameDay(x.date)).reduce((a,b)=>a+Number(b.amount||0),0);
  const monthIncome = incomeEntries.filter(x=>sameMonth(x.date)).reduce((a,b)=>a+Number(b.amount||0),0);
  const monthExpense = expenseEntries.filter(x=>sameMonth(x.date)).reduce((a,b)=>a+Number(b.amount||0),0);
  const balance = monthIncome - monthExpense;

  $("todayIncome").textContent = currency(todayIncome);
  $("todayExpense").textContent = currency(todayExpense);
  $("monthIncome").textContent = currency(monthIncome);
  $("monthExpense").textContent = currency(monthExpense);
  $("balance").textContent = currency(balance);
  $("goalView").textContent = currency(monthlyGoal);
  $("goalRemaining").textContent = currency(monthlyGoal - monthExpense);

  $("dailyIncomeTotals").innerHTML = groupedDailyIncome(incomeEntries).map(([date,total]) => `
    <div class="row"><div class="row-top"><div><strong>${date}</strong></div><div><span class="badge">Günlük Toplam ${currency(total)}</span></div></div></div>
  `).join("") || `<p class="muted">Henüz veri yok.</p>`;

  $("incomeList").innerHTML = incomeEntries.map(item => `
    <div class="row">
      <div class="row-top">
        <div><strong>${item.date}</strong><br><small>${item.hour} saat ${item.minute} dk</small></div>
        <div><strong>${currency(item.amount)}</strong></div>
      </div>
      ${item.note ? `<small>${escapeHtml(item.note)}</small>` : ""}
    </div>
  `).join("") || `<p class="muted">Henüz gelir kaydı yok.</p>`;

  $("expenseList").innerHTML = expenseEntries.map(item => `
    <div class="row">
      <div class="row-top">
        <div><strong>${escapeHtml(item.category)}</strong><br><small>${item.date}</small></div>
        <div><strong>${currency(item.amount)}</strong></div>
      </div>
      ${item.note ? `<small>${escapeHtml(item.note)}</small>` : ""}
      ${item.receiptUrl ? `<div><img class="thumb" src="${item.receiptUrl}" alt="Fiş"></div>` : ""}
    </div>
  `).join("") || `<p class="muted">Henüz gider kaydı yok.</p>`;

  $("billList").innerHTML = bills.map(item => {
    const due = daysUntil(item.date);
    return `<div class="row"><div class="row-top"><div><strong>${escapeHtml(item.name)}</strong><br><small>${item.date}</small></div><div><strong>${currency(item.amount)}</strong><br><small>${due >= 0 ? due + " gün kaldı" : "geçti"}</small></div></div></div>`;
  }).join("") || `<p class="muted">Henüz fatura kaydı yok.</p>`;

  renderCharts(monthIncome, monthExpense);
}

function renderCharts(monthIncome, monthExpense){
  if (overviewChart) overviewChart.destroy();
  if (categoryChart) categoryChart.destroy();

  overviewChart = new Chart($("overviewChart"), {
    type: "doughnut",
    data: { labels: ["Gelir", "Gider"], datasets: [{ data: [monthIncome, monthExpense] }] },
    options: { responsive:true, maintainAspectRatio:false }
  });

  const categoryTotals = expenseEntries.filter(x=>sameMonth(x.date)).reduce((acc, item) => {
    acc[item.category] = (acc[item.category] || 0) + Number(item.amount || 0);
    return acc;
  }, {});
  categoryChart = new Chart($("categoryChart"), {
    type: "bar",
    data: { labels: Object.keys(categoryTotals), datasets: [{ label:"Kategori", data:Object.values(categoryTotals) }] },
    options: { responsive:true, maintainAspectRatio:false, scales:{ y:{ beginAtZero:true } } }
  });
}

function daysUntil(dateString){
  const today = new Date(); today.setHours(0,0,0,0);
  const due = new Date(dateString); due.setHours(0,0,0,0);
  return Math.round((due - today) / 86400000);
}
function checkUpcomingBills(){
  const upcoming = bills.filter(x => { const d = daysUntil(x.date); return d >= 0 && d <= 1; });
  if (!upcoming.length) return alert("Yarın veya bugün son ödeme tarihi olan fatura yok.");
  const message = upcoming.map(x => `${x.name} - ${x.date} - ${currency(x.amount)}`).join("\n");
  alert("Yaklaşan faturalar:\n\n" + message);
  if ("Notification" in window && Notification.permission === "granted") {
    upcoming.forEach(x => new Notification("Fatura Hatırlatma", { body: `${x.name} için son ödeme ${x.date} - ${currency(x.amount)}` }));
  }
}

function exportCSV(filename, rows, columns){
  const header = columns.join(",");
  const body = rows.map(row => columns.map(col => csvEscape(row[col] ?? "")).join(",")).join("\n");
  downloadFile(filename, header + "\n" + body, "text/csv;charset=utf-8;");
}
function exportAll(){
  const merged = [
    ...incomeEntries.map(x => ({type:"Gelir", date:x.date, category:"Çalışma", amount:x.amount, note:x.note || ""})),
    ...expenseEntries.map(x => ({type:"Gider", date:x.date, category:x.category, amount:x.amount, note:x.note || ""}))
  ];
  const header = "type,date,category,amount,note";
  const body = merged.map(x => [x.type,x.date,x.category,x.amount,x.note].map(csvEscape).join(",")).join("\n");
  downloadFile("tum_kayitlar.csv", header + "\n" + body, "text/csv;charset=utf-8;");
}
function csvEscape(value){ const str = String(value).replaceAll('"', '""'); return `"${str}"`; }
function downloadFile(filename, content, type){
  const blob = new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
function escapeHtml(text){ const div = document.createElement("div"); div.textContent = text; return div.innerHTML; }
