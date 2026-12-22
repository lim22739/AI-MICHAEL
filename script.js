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

function showFallbackLink(label, url) {
  jarvisReply.innerHTML = `${escapeHtml(jarvisReply.textContent)} — <a href="${url}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8;font-weight:600;">${escapeHtml(label)}</a>`;
}

function openExternalUrl(url, label = "Buka tautan") {
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    window.location.href = url;
    showFallbackLink(label, url);
  }
}

function extractMapsQuery(rawText, payload) {
  const cleanedPayload = (payload || "").trim();
  if (cleanedPayload) return cleanedPayload;
  const extracted = rawText
    .replace(/buka\s+(google\s+)?maps(\s+ke|\s+di)?/i, "")
    .replace(/rute\s+(ke|di)?/i, "")
    .trim();
  return extracted || "Brigjen Katamso No. 2, Medan";
}

function parseAlarmPayload(rawText, payload) {
  const source = (payload || rawText || "").trim();
  const timeMatch = source.match(/(\d{1,2})[:.](\d{2})/) || source.match(/\bjam\s*(\d{1,2})\b/i);

  let hour = 7;
  let minute = 0;

  if (timeMatch) {
    hour = Math.min(23, Math.max(0, parseInt(timeMatch[1], 10)));
    minute = timeMatch[2] ? Math.min(59, Math.max(0, parseInt(timeMatch[2], 10))) : 0;
  }

  const labelPart = source.includes("|") ? source.split("|")[1].trim() : "";
  const label = labelPart || "AI MICHAEL";
  return { hour, minute, label };
}

function openDeviceAlarm(hour, minute, label) {
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const intentUrl = `intent:#Intent;action=android.intent.action.SET_ALARM;i.android.intent.extra.alarm.HOUR=${hour};i.android.intent.extra.alarm.MINUTES=${minute};S.android.intent.extra.alarm.MESSAGE=${encodeURIComponent(label)};end`;

  showFallbackLink(`Set Alarm ${hh}:${mm}`, intentUrl);
  window.location.href = intentUrl;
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
    if (lower.includes("jam berapa") || lower.includes("tanggal berapa")) {
      const now = new Date().toLocaleString("id-ID", { dateStyle: "full", timeStyle: "short" });
      await insertLog(text, "time_check", "LOCAL_CLOCK", "ok");
      speak(`Sekarang ${now}.`);
      showLog(`Waktu: ${now}`);
      setStatus("Terhubung");
      return;
    }

    let reply = "Siap, sudah diproses.";
    let action = "none";
    let payload = "";

    try {
      const ai = await askGeminiBrain(text);
      reply = ai.reply || reply;
      action = ai.action || action;
      payload = (ai.payload || "").trim();
    } catch (aiErr) {
      if (lower.includes("maps")) {
        action = "open_maps";
        payload = extractMapsQuery(text, "");
        reply = `Membuka Google Maps ke ${payload}.`;
        showLog(`Fallback lokal maps (AI error: ${aiErr.message})`);
      } else if (lower.includes("alarm")) {
        action = "set_alarm";
        payload = text;
        reply = "Menyiapkan alarm.";
        showLog(`Fallback lokal alarm (AI error: ${aiErr.message})`);
      } else {
        throw aiErr;
      }
    }

    if (action === "open_maps" || lower.includes("maps")) {
      const mapsQuery = extractMapsQuery(text, payload);
      const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`;
      await insertLog(text, "open_maps", `MAPS: ${mapsQuery}`, "ok");
      speak(reply || `Membuka Google Maps ke ${mapsQuery}.`);
      showLog(`[AI open_maps] ${mapsQuery}`);
      openExternalUrl(mapsUrl, "Buka Google Maps");
      setStatus("Terhubung");
      return;
    }

    if (action === "set_alarm" || lower.includes("alarm")) {
      const { hour, minute, label } = parseAlarmPayload(text, payload);
      const hh = String(hour).padStart(2, "0");
      const mm = String(minute).padStart(2, "0");
      await insertLog(text, "set_alarm", `ALARM ${hh}:${mm} (${label})`, "ok");
      await createTaskDirect(`Alarm ${hh}:${mm} - ${label}`, "general", "Dicatat oleh AI MICHAEL");
      speak(reply || `Menyiapkan alarm jam ${hh}:${mm}.`);
      showLog(`[AI set_alarm] ${hh}:${mm} - ${label}`);
      openDeviceAlarm(hour, minute, label);
      setStatus("Terhubung");
      return;
    }

    await insertLog(text, action, `AI_BRAIN: ${payload || reply}`, "ok");
    speak(reply);
    showLog(`[AI ${action}] ${reply}`);

    if (action === "open_youtube") {
      const query = encodeURIComponent(payload);
      const ytUrl = query
        ? `https://m.youtube.com/results?search_query=${query}`
        : "https://m.youtube.com";
      openExternalUrl(ytUrl, "Buka YouTube");
    } else if (action === "open_whatsapp") {
      openExternalUrl("https://wa.me/", "Buka WhatsApp");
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
