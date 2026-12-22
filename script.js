const SUPABASE_URL = "https://xolbsjetmtinflgbxfsv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_cK1woRQhCoBKBo3FeQd4WA_Epsgaw9M";

const headers = {
  "apikey": SUPABASE_ANON_KEY,
  "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
  "Content-Type": "application/json",
  "Prefer": "return=representation"
};

const statusBadge = document.getElementById("status-badge");
const cmdForm = document.getElementById("cmd-form");
const cmdInput = document.getElementById("cmd-input");
const voiceBtn = document.getElementById("voice-btn");
const stopVoiceBtn = document.getElementById("stop-voice-btn");
const jarvisReply = document.getElementById("jarvis-reply");

const taskForm = document.getElementById("task-form");
const taskList = document.getElementById("task-list");
const refreshBtn = document.getElementById("refresh-btn");
const logOutput = document.getElementById("log-output");

function setStatus(text, isError = false) {
  statusBadge.textContent = text;
  statusBadge.style.color = isError ? "#f87171" : "#38bdf8";
}

function showLog(message) {
  const time = new Date().toLocaleTimeString("id-ID");
  logOutput.textContent = `[${time}] ${message}`;
}

function speak(text) {
  jarvisReply.textContent = text;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "id-ID";
    window.speechSynthesis.speak(utter);
  }
}

async function insertLog(userPrompt, intentName, sqlSummary, resultStatus = "ok") {
  await fetch(`${SUPABASE_URL}/rest/v1/agent_logs`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      user_prompt: userPrompt,
      intent_name: intentName,
      sql_summary: sqlSummary,
      result_status: resultStatus
    })
  });
}

async function createTaskDirect(title, category = "general", notes = null) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/agent_tasks`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title,
      category,
      notes,
      status: "pending"
    })
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }
  await insertLog(title, "create_task", `INSERT agent_tasks (${category})`, "ok");
  await fetchTasks();
}

async function fetchTasks() {
  setStatus("Memuat...");
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/agent_tasks?select=*&order=created_at.desc`, {
      method: "GET",
      headers
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    }
    const tasks = await res.json();
    renderTasks(tasks);
    setStatus("Terhubung");
    showLog(`Berhasil memuat ${tasks.length} tugas.`);
  } catch (err) {
    setStatus("Error", true);
    showLog(`Gagal fetchTasks: ${err.message}`);
    taskList.innerHTML = `<p class="muted">Gagal memuat data. Cek URL, key, atau RLS policy di Supabase.</p>`;
  }
}

function renderTasks(tasks) {
  if (!tasks.length) {
    taskList.innerHTML = `<p class="muted">Belum ada tugas tersimpan.</p>`;
    return;
  }

  taskList.innerHTML = tasks
    .map(
      (t) => `
      <div class="task-item">
        <strong>${escapeHtml(t.title)}</strong>
        <span class="task-meta">${escapeHtml(t.category)} • ${escapeHtml(t.status)}</span>
        ${t.notes ? `<span class="muted">${escapeHtml(t.notes)}</span>` : ""}
        <div class="task-actions">
          ${t.status !== "done" ? `<button type="button" class="btn-done" onclick="markDone(${t.id})">Selesai</button>` : ""}
          <button type="button" class="btn-delete" onclick="deleteTask(${t.id})">Hapus</button>
        </div>
      </div>
    `
    )
    .join("");
}

async function markDone(id) {
  setStatus("Mengupdate...");
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/agent_tasks?id=eq.${id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status: "done" })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    await insertLog(`task #${id}`, "complete_task", `UPDATE agent_tasks SET status='done' WHERE id=${id}`, "ok");
    showLog(`Tugas #${id} ditandai selesai.`);
    await fetchTasks();
  } catch (err) {
    setStatus("Error", true);
    showLog(`Gagal update: ${err.message}`);
  }
}

async function deleteTask(id) {
  setStatus("Menghapus...");
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/agent_tasks?id=eq.${id}`, {
      method: "DELETE",
      headers
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    await insertLog(`task #${id}`, "delete_task", `DELETE agent_tasks WHERE id=${id}`, "ok");
    showLog(`Tugas #${id} dihapus.`);
    await fetchTasks();
  } catch (err) {
    setStatus("Error", true);
    showLog(`Gagal hapus: ${err.message}`);
  }
}

async function askGeminiBrain(prompt) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/ai-brain`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
      "apikey": SUPABASE_ANON_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ prompt })
  });

  if (!res.ok) {
    throw new Error(`Edge Function HTTP ${res.status}: ${await res.text()}`);
  }

  return await res.json();
}

async function runCommand(rawText) {
  const text = rawText.trim();
  if (!text) return;
  const lower = text.toLowerCase();

  setStatus("Berpikir...");
  try {
    // Perintah instan lokal (tanpa nunggu AI)
    if (lower.includes("jam berapa") || lower.includes("tanggal berapa")) {
      const now = new Date().toLocaleString("id-ID", { dateStyle: "full", timeStyle: "short" });
      await insertLog(text, "time_check", "LOCAL_CLOCK", "ok");
      speak(`Sekarang ${now}.`);
      showLog(`Waktu: ${now}`);
      setStatus("Terhubung");
      return;
    }

    // Kirim ke Otak Gemini via Supabase Edge Function
    const ai = await askGeminiBrain(text);
    const reply = ai.reply || "Siap, sudah diproses.";
    const action = ai.action || "none";
    const payload = (ai.payload || "").trim();

    await insertLog(text, action, `AI_BRAIN: ${payload || reply}`, "ok");
    speak(reply);
    showLog(`[AI ${action}] ${reply}`);

    if (action === "open_maps") {
      const query = encodeURIComponent(payload || "Medan");
      setTimeout(() => {
        window.location.href = `https://www.google.com/maps/search/?api=1&query=${query}`;
      }, 800);
    } else if (action === "open_youtube") {
      const query = encodeURIComponent(payload);
      setTimeout(() => {
        window.location.href = query
          ? `https://m.youtube.com/results?search_query=${query}`
          : "https://m.youtube.com";
      }, 800);
    } else if (action === "open_whatsapp") {
      setTimeout(() => {
        window.location.href = "https://wa.me/";
      }, 800);
    } else if (action === "create_task" && payload) {
      await createTaskDirect(payload, "general", "Dibuat oleh AI MICHAEL (Gemini)");
    }

    setStatus("Terhubung");
  } catch (err) {
    setStatus("Error", true);
    showLog(`Gagal jalankan perintah: ${err.message}`);
    speak("Maaf, gagal terhubung ke otak AI.");
  }
}

cmdForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = cmdInput.value.trim();
  if (!text) return;
  cmdInput.value = "";
  await runCommand(text);
});

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "id-ID";
  recognition.interimResults = false;

  recognition.onresult = async (event) => {
    const transcript = event.results[0][0].transcript;
    cmdInput.value = transcript;
    await runCommand(transcript);
  };

  recognition.onerror = (event) => {
    showLog(`Speech error: ${event.error}`);
    setStatus("Terhubung");
  };
}

voiceBtn.addEventListener("click", () => {
  if (!recognition) {
    speak("Browser ini belum mendukung pengenalan suara.");
    return;
  }
  setStatus("Mendengarkan...");
  recognition.start();
});

stopVoiceBtn.addEventListener("click", () => {
  if (recognition) recognition.stop();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  setStatus("Terhubung");
});

taskForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = document.getElementById("task-title").value.trim();
  const category = document.getElementById("task-category").value;
  const notes = document.getElementById("task-notes").value.trim();
  if (!title) return;

  setStatus("Menyimpan...");
  try {
    await createTaskDirect(title, category, notes || null);
    taskForm.reset();
    showLog(`Tugas "${title}" tersimpan.`);
  } catch (err) {
    setStatus("Error", true);
    showLog(`Gagal simpan: ${err.message}`);
  }
});

refreshBtn.addEventListener("click", fetchTasks);

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

fetchTasks();
