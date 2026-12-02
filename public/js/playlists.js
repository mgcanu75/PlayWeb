import { playAudioTrack, playYouTube } from "./player.js?v=1";

const PLAYLISTS_KEY = "playweb_playlists_v1";

function loadStoredPlaylists() {
  try {
    const raw = localStorage.getItem(PLAYLISTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredPlaylists(list) {
  try {
    localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(list));
  } catch (_) {}
}

function makeShortId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID().slice(0, 8);
  return Math.random().toString(36).slice(2, 10);
}

let ctx = null;
let playlists = [];
let selectedPlaylistId = null;
let pendingTrackForModal = null;
let inlineSearchQuery = "";
let inlineSearchResults = [];

const els = {
  countBadge: document.getElementById("playlistCountBadge"),
  newBtn: document.getElementById("newPlaylistBtn"),
  formPanel: document.getElementById("newPlaylistFormPanel"),
  form: document.getElementById("newPlaylistForm"),
  nameInput: document.getElementById("newPlaylistName"),
  descInput: document.getElementById("newPlaylistDesc"),
  cancelBtn: document.getElementById("cancelNewPlaylistBtn"),
  grid: document.getElementById("playlistsGrid"),
  detail: document.getElementById("playlistDetail"),

  // Modal añadir a lista
  modal: document.getElementById("addToPlaylistModal"),
  closeModalBtn: document.getElementById("closePlaylistModalBtn"),
  modalPreview: document.getElementById("modalTrackPreview"),
  modalList: document.getElementById("modalPlaylistList"),
  modalQuickForm: document.getElementById("modalQuickCreateForm"),
  modalQuickName: document.getElementById("modalQuickPlaylistName"),
};

export async function initPlaylists(appCtx) {
  ctx = appCtx;

  els.newBtn.addEventListener("click", () => {
    els.formPanel.classList.remove("hidden");
    els.nameInput.focus();
  });

  els.cancelBtn.addEventListener("click", () => {
    els.formPanel.classList.add("hidden");
    els.form.reset();
  });

  els.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = els.nameInput.value.trim();
    const description = els.descInput.value.trim();
    if (!name) return;
    const created = await createPlaylist(name, description);
    els.form.reset();
    els.formPanel.classList.add("hidden");
    if (created) {
      selectedPlaylistId = created.id;
      inlineSearchQuery = "";
      inlineSearchResults = [];
      renderPlaylists();
    }
  });

  // Modal events
  els.closeModalBtn.addEventListener("click", closeAddToPlaylistModal);
  els.modal.addEventListener("click", (e) => {
    if (e.target === els.modal) closeAddToPlaylistModal();
  });

  els.modalQuickForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = els.modalQuickName.value.trim();
    if (!name || !pendingTrackForModal) return;
    const pl = await createPlaylist(name, "");
    if (pl) {
      await addTrackToPlaylist(pl.id, pendingTrackForModal);
      els.modalQuickName.value = "";
      closeAddToPlaylistModal();
    }
  });

  await fetchPlaylists();
}

export async function fetchPlaylists({ silent = false } = {}) {
  const next = loadStoredPlaylists();
  const changed = JSON.stringify(next) !== JSON.stringify(playlists);
  if (silent && !changed) return false;

  playlists = next;
  updateBadge();
  renderPlaylists();

  if (els.modal && !els.modal.classList.contains("hidden")) {
    renderModalList();
  }
  return changed;
}

function updateBadge() {
  els.countBadge.textContent = String(playlists.length);
}

async function createPlaylist(name, description) {
  const cleanName = (name || "").trim();
  if (!cleanName) {
    ctx.toast("El nombre de la lista es obligatorio.");
    return null;
  }
  const pl = {
    id: makeShortId(),
    name: cleanName,
    description: (description || "").trim(),
    createdAt: Math.floor(Date.now() / 1000),
    items: [],
  };
  playlists.unshift(pl);
  saveStoredPlaylists(playlists);
  updateBadge();
  renderPlaylists();
  ctx.toast(`Lista "${cleanName}" creada`);
  return pl;
}

async function addTrackToPlaylist(playlistId, track) {
  const target = playlists.find((p) => p.id === playlistId);
  if (!target) {
    ctx.toast("Lista no encontrada");
    return;
  }
  const item = {
    id: track.videoId || track.id || makeShortId(),
    videoId: track.videoId || "",
    title: (track.title || track.name || "Sin título").trim(),
    channel: (track.channel || track.subtitle || "").trim(),
    duration: track.duration || "",
    thumbnail: track.thumbnail || track.logo || "",
    audioOnly: track.audioOnly !== undefined ? Boolean(track.audioOnly) : true,
    addedAt: Math.floor(Date.now() / 1000),
  };
  if (!Array.isArray(target.items)) target.items = [];
  if (!target.items.some((i) => i.videoId && i.videoId === item.videoId)) {
    target.items.push(item);
  }
  saveStoredPlaylists(playlists);
  updateBadge();
  renderPlaylists();
  ctx.toast(`Añadida a "${target.name}"`);
}

async function removeTrackFromPlaylist(playlistId, itemId) {
  const target = playlists.find((p) => p.id === playlistId);
  if (!target) return;
  target.items = (target.items || []).filter((i) => i.id !== itemId && i.videoId !== itemId);
  saveStoredPlaylists(playlists);
  updateBadge();
  renderPlaylists();
  ctx.toast("Pista eliminada de la lista");
}

async function deletePlaylist(playlistId) {
  playlists = playlists.filter((p) => p.id !== playlistId);
  if (selectedPlaylistId === playlistId) selectedPlaylistId = null;
  saveStoredPlaylists(playlists);
  updateBadge();
  renderPlaylists();
  ctx.toast("Lista eliminada");
}

async function renamePlaylist(playlistId, name, description) {
  const target = playlists.find((p) => p.id === playlistId);
  if (!target) return false;
  const cleanName = (name || "").trim();
  if (!cleanName) {
    ctx.toast("El nombre no puede estar vacío");
    return false;
  }
  target.name = cleanName;
  target.description = (description || "").trim();
  saveStoredPlaylists(playlists);
  updateBadge();
  renderPlaylists();
  ctx.toast(`Lista renombrada a "${cleanName}"`);
  return true;
}

async function reorderPlaylistItem(playlistId, fromIndex, toIndex) {
  const pl = playlists.find((p) => p.id === playlistId);
  if (!pl || !pl.items) return;
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= pl.items.length || toIndex >= pl.items.length || fromIndex === toIndex) return;

  const moved = pl.items.splice(fromIndex, 1)[0];
  pl.items.splice(toIndex, 0, moved);
  saveStoredPlaylists(playlists);
  renderPlaylists();
}

export async function openAddToPlaylistModal(track) {
  pendingTrackForModal = track;
  els.modalPreview.textContent = `${track.title || track.name}${track.channel ? ` · ${track.channel}` : ""}`;
  els.modalList.innerHTML = `<div style="font-size:0.85rem;color:var(--text-muted);padding:8px 0;">Cargando tus listas...</div>`;
  els.modal.classList.remove("hidden");
  await fetchPlaylists();
  renderModalList();
}

function closeAddToPlaylistModal() {
  pendingTrackForModal = null;
  els.modal.classList.add("hidden");
}

function renderModalList() {
  if (!playlists.length) {
    els.modalList.innerHTML = `<div style="font-size:0.85rem;color:var(--text-muted);padding:8px 0;">Aún no tienes ninguna lista. Crea la primera abajo:</div>`;
    return;
  }

  els.modalList.innerHTML = playlists
    .map(
      (pl) => `
      <div class="modal-playlist-item" data-id="${ctx.escapeHtml(pl.id)}">
        <div>
          <strong>🎶 ${ctx.escapeHtml(pl.name)}</strong>
          <div style="font-size:0.76rem;color:var(--text-muted);">${(pl.items || []).length} pista${(pl.items || []).length === 1 ? "" : "s"}</div>
        </div>
        <span style="color:#a5b4fc;font-size:0.82rem;font-weight:600;">+ Añadir</span>
      </div>
    `
    )
    .join("");

  els.modalList.onclick = async (e) => {
    const row = e.target.closest(".modal-playlist-item");
    if (!row || !pendingTrackForModal) return;
    await addTrackToPlaylist(row.dataset.id, pendingTrackForModal);
    closeAddToPlaylistModal();
  };
}

export function renderPlaylists() {
  if (!ctx) return;

  if (selectedPlaylistId) {
    const pl = playlists.find((p) => p.id === selectedPlaylistId);
    if (pl) {
      renderPlaylistDetail(pl);
      return;
    }
    selectedPlaylistId = null;
  }

  els.detail.classList.add("hidden");
  els.grid.classList.remove("hidden");

  if (!playlists.length) {
    els.grid.innerHTML = `
      <div class="empty-state">
        <h3>Aún no has creado ninguna lista de reproducción</h3>
        <p>Pulsa <strong>+ Nueva Lista</strong> o añade cualquier canción desde el buscador de <strong>Vídeos y Música</strong>.</p>
      </div>
    `;
    return;
  }

  els.grid.innerHTML = playlists
    .map((pl) => {
      const items = pl.items || [];
      const cover = items[0]?.thumbnail || "";
      return `
        <div class="media-card" data-id="${ctx.escapeHtml(pl.id)}">
          <div class="card-top">
            <div class="station-avatar" style="background:linear-gradient(135deg,#6366f1,#ec4899);">
              ${cover ? `<img src="${ctx.escapeHtml(cover)}" style="object-fit:cover;padding:0;" alt="" onerror="this.remove()"/>` : "🎶"}
            </div>
            <div style="min-width:0;flex:1;">
              <div class="card-title">${ctx.escapeHtml(pl.name)}</div>
              <div class="card-sub">${items.length} canción${items.length === 1 ? "" : "es"}</div>
            </div>
          </div>
          ${pl.description ? `<div class="card-desc">${ctx.escapeHtml(pl.description)}</div>` : ""}
          <div class="video-card-actions">
            <button class="btn-mini primary" data-action="play">▶ Escuchar lista</button>
            <button class="btn-mini" data-action="open">Ver pistas</button>
            <button class="btn-mini" data-action="rename" title="Cambiar nombre" style="flex:0 0 auto;padding:6px 10px;">✏️</button>
            <button class="btn-mini" data-action="delete" title="Eliminar lista" style="flex:0 0 auto;padding:6px 10px;">🗑</button>
          </div>
        </div>
      `;
    })
    .join("");

  els.grid.onclick = (e) => {
    const card = e.target.closest(".media-card");
    if (!card) return;
    const pl = playlists.find((p) => p.id === card.dataset.id);
    if (!pl) return;

    const actionBtn = e.target.closest("[data-action]");
    const action = actionBtn ? actionBtn.dataset.action : "open";

    if (action === "rename") {
      e.stopPropagation();
      const newName = prompt("Nuevo nombre para la lista:", pl.name);
      if (newName && newName.trim() && newName.trim() !== pl.name) {
        renamePlaylist(pl.id, newName.trim(), pl.description || "");
      }
      return;
    }

    if (action === "delete") {
      e.stopPropagation();
      if (confirm(`¿Eliminar la lista "${pl.name}"?`)) {
        deletePlaylist(pl.id);
      }
      return;
    }

    if (action === "play") {
      e.stopPropagation();
      if (!pl.items || !pl.items.length) {
        ctx.toast("Esta lista está vacía. Añade canciones desde el buscador.");
        return;
      }
      playAudioTrack(pl.items[0], pl.items, 0);
      return;
    }

    selectedPlaylistId = pl.id;
    inlineSearchQuery = "";
    inlineSearchResults = [];
    renderPlaylistDetail(pl);
  };
}

function renderPlaylistDetail(pl) {
  els.grid.classList.add("hidden");
  els.detail.classList.remove("hidden");
  const items = pl.items || [];
  const existingIds = new Set(items.map((i) => i.videoId));
  const activeKey = ctx.getActiveFavKey();

  els.detail.innerHTML = `
    <div class="playlist-hero">
      <div>
        <h2>🎶 ${ctx.escapeHtml(pl.name)}</h2>
        <p class="subtitle">${ctx.escapeHtml(pl.description || `${items.length} pista${items.length === 1 ? "" : "s"} · Reproducción continua solo audio`)}</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button class="btn btn-primary" id="plPlayAllBtn" ${items.length ? "" : "disabled"}>▶ Reproducir todo (Solo Audio)</button>
        <button class="btn btn-secondary" id="plRenameBtn">✏️ Renombrar</button>
        <button class="btn btn-secondary" id="plBackBtn">← Todas las listas</button>
        <button class="btn btn-danger" id="plDeleteBtn">🗑 Eliminar lista</button>
      </div>
    </div>

    <div class="card-panel hidden" id="plRenamePanel" style="margin-bottom:16px;padding:14px;">
      <form id="plRenameForm" class="iptv-form" style="margin-top:0;">
        <div class="form-grid-2">
          <div class="form-row">
            <label>Nuevo nombre de la lista</label>
            <input type="text" id="plRenameNameInput" value="${ctx.escapeHtml(pl.name)}" required />
          </div>
          <div class="form-row">
            <label>Descripción (opcional)</label>
            <input type="text" id="plRenameDescInput" value="${ctx.escapeHtml(pl.description || "")}" placeholder="Descripción de la lista..." />
          </div>
        </div>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary">Guardar cambios</button>
          <button type="button" class="btn btn-secondary" id="plRenameCancelBtn">Cancelar</button>
        </div>
      </form>
    </div>

    <div class="card-panel" style="margin-bottom:20px;padding:16px;">
      <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;">➕ Añadir canciones a "${ctx.escapeHtml(pl.name)}"</div>
      <form id="plInlineSearchForm" class="search-hero-bar" style="margin-bottom:${inlineSearchResults.length ? "14px" : "0"};">
        <input
          type="text"
          id="plInlineSearchInput"
          class="input-search"
          style="max-width:none;flex:1;"
          value="${ctx.escapeHtml(inlineSearchQuery)}"
          placeholder="Busca una canción o artista para añadir aquí (ej. Alejandro Sanz, Queen, Estopa)..."
        />
        <button type="submit" class="btn btn-primary">Buscar canciones</button>
      </form>
      <div id="plInlineResults" class="song-list">
        ${
          inlineSearchResults.length
            ? inlineSearchResults
                .slice(0, 10)
                .map((r, rIdx) => {
                  const already = existingIds.has(r.videoId);
                  return `
                    <div class="song-row" data-ridx="${rIdx}">
                      <div class="song-cover">
                        <img src="${ctx.escapeHtml(r.thumbnail)}" alt="" loading="lazy" />
                      </div>
                      <div class="song-meta">
                        <div class="song-title">${ctx.escapeHtml(r.title)}</div>
                        <div class="song-artist">${ctx.escapeHtml(r.channel)} · ${ctx.escapeHtml(r.duration)}</div>
                      </div>
                      <div class="song-actions">
                        <button class="btn-mini" data-raction="preview" title="Escuchar solo audio">▶</button>
                        <button class="btn-mini ${already ? "" : "primary"}" data-raction="add" ${already ? "disabled" : ""}>
                          ${already ? "✓ Añadida" : "+ Añadir"}
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join("")
            : ""
        }
      </div>
    </div>

    <div class="song-list" id="plSongList">
      ${
        items.length
          ? items
              .map((t, idx) => {
                const isPlaying = activeKey === `music:${t.videoId}`;
                return `
                  <div class="song-row ${isPlaying ? "playing" : ""}" data-idx="${idx}" draggable="true">
                    <span class="song-num">${isPlaying ? "▶" : idx + 1}</span>
                    <div class="song-cover">
                      ${t.thumbnail ? `<img src="${ctx.escapeHtml(t.thumbnail)}" alt="" loading="lazy"/>` : "🎵"}
                    </div>
                    <div class="song-meta">
                      <div class="song-title">${ctx.escapeHtml(t.title)}</div>
                      <div class="song-artist">${ctx.escapeHtml(t.channel || "Música")}</div>
                    </div>
                    <span class="song-duration">${ctx.escapeHtml(t.duration || "")}</span>
                    <div class="song-actions">
                      <button class="btn-mini" data-action="up" title="Subir posición" ${idx === 0 ? "disabled" : ""}>↑</button>
                      <button class="btn-mini" data-action="down" title="Bajar posición" ${idx === items.length - 1 ? "disabled" : ""}>↓</button>
                      <button class="btn-mini primary" data-action="audio">▶ Audio</button>
                      <button class="btn-mini" data-action="video" title="Abrir vídeo">🎬</button>
                      <button class="btn-mini" data-action="remove" title="Quitar de la lista">✕</button>
                    </div>
                  </div>
                `;
              })
              .join("")
          : `<div class="empty-state"><h3>Esta lista aún no tiene canciones</h3><p>Usa el buscador de arriba para añadir canciones directamente a <strong>${ctx.escapeHtml(pl.name)}</strong>.</p></div>`
      }
    </div>
  `;

  document.getElementById("plBackBtn").onclick = () => {
    selectedPlaylistId = null;
    inlineSearchQuery = "";
    inlineSearchResults = [];
    renderPlaylists();
  };

  const renameBtn = document.getElementById("plRenameBtn");
  const renamePanel = document.getElementById("plRenamePanel");
  const renameForm = document.getElementById("plRenameForm");
  const renameCancelBtn = document.getElementById("plRenameCancelBtn");
  const renameNameInput = document.getElementById("plRenameNameInput");
  const renameDescInput = document.getElementById("plRenameDescInput");

  if (renameBtn && renamePanel) {
    renameBtn.onclick = () => {
      renamePanel.classList.toggle("hidden");
      if (!renamePanel.classList.contains("hidden") && renameNameInput) {
        renameNameInput.focus();
        renameNameInput.select();
      }
    };
  }
  if (renameCancelBtn && renamePanel) {
    renameCancelBtn.onclick = () => renamePanel.classList.add("hidden");
  }
  if (renameForm) {
    renameForm.onsubmit = async (e) => {
      e.preventDefault();
      const newName = (renameNameInput?.value || "").trim();
      const newDesc = (renameDescInput?.value || "").trim();
      if (!newName) return;
      const ok = await renamePlaylist(pl.id, newName, newDesc);
      if (ok && renamePanel) renamePanel.classList.add("hidden");
    };
  }

  document.getElementById("plDeleteBtn").onclick = () => {
    if (confirm(`¿Eliminar la lista "${pl.name}"?`)) {
      deletePlaylist(pl.id);
    }
  };

  const playAllBtn = document.getElementById("plPlayAllBtn");
  if (playAllBtn) {
    playAllBtn.onclick = () => {
      if (items.length) playAudioTrack(items[0], items, 0);
    };
  }

  // Buscador integrado dentro de la lista
  const inlineForm = document.getElementById("plInlineSearchForm");
  const inlineInput = document.getElementById("plInlineSearchInput");
  const inlineResultsEl = document.getElementById("plInlineResults");

  inlineForm.onsubmit = async (e) => {
    e.preventDefault();
    const q = inlineInput.value.trim();
    if (!q) return;
    inlineSearchQuery = q;
    inlineResultsEl.innerHTML = `<div style="padding:12px;color:var(--text-muted);font-size:0.86rem;">Buscando canciones para "${ctx.escapeHtml(q)}"...</div>`;
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&mode=music`);
      const data = await res.json();
      inlineSearchResults = data.results || [];
      renderPlaylistDetail(pl);
    } catch (err) {
      inlineResultsEl.innerHTML = `<div style="padding:12px;color:#fca5a5;">Error buscando: ${ctx.escapeHtml(err.message)}</div>`;
    }
  };

  inlineResultsEl.onclick = async (e) => {
    const row = e.target.closest(".song-row");
    if (!row) return;
    const track = inlineSearchResults[parseInt(row.dataset.ridx, 10)];
    if (!track) return;
    const actionEl = e.target.closest("[data-raction]");
    const action = actionEl ? actionEl.dataset.raction : "add";

    if (action === "preview") {
      e.stopPropagation();
      playAudioTrack(track, inlineSearchResults, parseInt(row.dataset.ridx, 10));
      return;
    }

    await addTrackToPlaylist(pl.id, { ...track, audioOnly: true });
  };

  const songList = document.getElementById("plSongList");
  songList.onclick = (e) => {
    const row = e.target.closest(".song-row");
    if (!row) return;
    const idx = parseInt(row.dataset.idx, 10);
    const track = items[idx];
    if (!track) return;

    const actionEl = e.target.closest("[data-action]");
    const action = actionEl ? actionEl.dataset.action : "audio";

    if (action === "up") {
      e.stopPropagation();
      reorderPlaylistItem(pl.id, idx, idx - 1);
      return;
    }

    if (action === "down") {
      e.stopPropagation();
      reorderPlaylistItem(pl.id, idx, idx + 1);
      return;
    }

    if (action === "remove") {
      e.stopPropagation();
      removeTrackFromPlaylist(pl.id, track.id || track.videoId);
      return;
    }

    if (action === "video") {
      e.stopPropagation();
      playYouTube(track);
      return;
    }

    playAudioTrack(track, items, idx);
  };

  // Arrastrar y soltar (escritorio) para reordenar pistas
  let dragFromIdx = null;
  songList.ondragstart = (e) => {
    const row = e.target.closest(".song-row");
    if (!row) return;
    dragFromIdx = parseInt(row.dataset.idx, 10);
    row.style.opacity = "0.5";
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  };
  songList.ondragend = (e) => {
    const row = e.target.closest(".song-row");
    if (row) row.style.opacity = "";
    dragFromIdx = null;
  };
  songList.ondragover = (e) => {
    if (dragFromIdx === null) return;
    e.preventDefault();
  };
  songList.ondrop = (e) => {
    if (dragFromIdx === null) return;
    e.preventDefault();
    const row = e.target.closest(".song-row");
    if (!row) return;
    const toIdx = parseInt(row.dataset.idx, 10);
    const fromIdx = dragFromIdx;
    dragFromIdx = null;
    if (Number.isFinite(fromIdx) && Number.isFinite(toIdx) && fromIdx !== toIdx) {
      reorderPlaylistItem(pl.id, fromIdx, toIdx);
    }
  };
}
