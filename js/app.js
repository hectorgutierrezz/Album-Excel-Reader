/**
 * Music Library Browser - Main Web Application Script
 * Provides UI interaction, automated Excel loading, filters, and rendering.
 */

document.addEventListener('DOMContentLoaded', () => {
  // App State
  const state = {
    library: new MusicLibraryJS(),
    currentRecords: [],
    selectedGenre: 'Any',
    selectedLanguage: 'Any',
    viewMode: 'mono', // 'mono' or 'table'
    fontSize: 13,
    theme: localStorage.getItem('music_theme') || 'Dark',
    selectedRowIndex: null,
    sortCol: null,
    sortAsc: true,
    coverRecordByKey: new Map()
  };

  // DOM Elements
  const elements = {
    // Filter Inputs
    artistInput: document.getElementById('artist-input'),
    titleInput: document.getElementById('title-input'),
    btnOpenGenreModal: document.getElementById('btn-open-genre-modal'),
    selectedGenreLabel: document.getElementById('selected-genre-label'),
    btnOpenLangModal: document.getElementById('btn-open-lang-modal'),
    selectedLangLabel: document.getElementById('selected-lang-label'),
    typeSelect: document.getElementById('type-select'),
    yearStartInput: document.getElementById('year-start-input'),
    yearEndInput: document.getElementById('year-end-input'),
    ratingOpSelect: document.getElementById('rating-op-select'),
    ratingSlider: document.getElementById('rating-slider'),
    ratingFeedbackLabel: document.getElementById('rating-feedback-label'),

    // Action buttons
    btnApplyFilters: document.getElementById('btn-apply-filters'),
    btnClearFilters: document.getElementById('btn-clear-filters'),
    themeSelect: document.getElementById('theme-select'),

    // Header Controls
    statsText: document.getElementById('stats-text'),
    activeFilterTags: document.getElementById('active-filter-tags'),
    btnViewMono: document.getElementById('btn-view-mono'),
    btnViewTable: document.getElementById('btn-view-table'),
    btnViewCovers: document.getElementById('btn-view-covers'),
    btnZoomOut: document.getElementById('btn-zoom-out'),
    btnZoomIn: document.getElementById('btn-zoom-in'),

    // Display areas
    resultsContainer: document.getElementById('results-container'),
    monoDisplay: document.getElementById('mono-display'),
    tableDisplay: document.getElementById('table-display'),
    tableBody: document.getElementById('table-body'),
    coversDisplay: document.getElementById('covers-display'),

    // Album detail modal
    albumModal: document.getElementById('album-modal'),
    btnCloseAlbumModal: document.getElementById('btn-close-album-modal'),
    albumModalTitle: document.getElementById('album-modal-title'),
    albumModalBody: document.getElementById('album-modal-body'),

    // Modals
    genreModal: document.getElementById('genre-modal'),
    btnCloseGenreModal: document.getElementById('btn-close-genre-modal'),
    genreSearchInput: document.getElementById('genre-search-input'),
    genreOptionsList: document.getElementById('genre-options-list'),

    langModal: document.getElementById('lang-modal'),
    btnCloseLangModal: document.getElementById('btn-close-lang-modal'),
    langSearchInput: document.getElementById('lang-search-input'),
    langOptionsList: document.getElementById('lang-options-list'),

    artistModal: document.getElementById('artist-modal'),
    btnOpenArtistsModal: document.getElementById('btn-open-artists-modal'),
    btnCloseArtistModal: document.getElementById('btn-close-artist-modal'),
    artistSearchInput: document.getElementById('artist-search-input'),
    artistOptionsList: document.getElementById('artist-options-list')
  };

  // --- Theme Management ---
  function applyTheme(theme) {
    state.theme = theme;
    localStorage.setItem('music_theme', theme);
    elements.themeSelect.value = theme;

    if (theme === 'System') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      document.documentElement.setAttribute('data-theme', theme.toLowerCase());
    }
  }

  elements.themeSelect.addEventListener('change', (e) => applyTheme(e.target.value));
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.theme === 'System') applyTheme('System');
  });
  applyTheme(state.theme);

  // --- Zoom Font Size Management ---
  function setFontSize(newSize) {
    state.fontSize = Math.max(9, Math.min(28, newSize));
    document.documentElement.style.setProperty('--font-size-table', `${state.fontSize}px`);
  }

  elements.btnZoomOut.addEventListener('click', () => setFontSize(state.fontSize - 1));
  elements.btnZoomIn.addEventListener('click', () => setFontSize(state.fontSize + 1));

  // --- View Mode Toggle ---
  function setViewMode(mode) {
    state.viewMode = mode;
    elements.btnViewMono.classList.toggle('active', mode === 'mono');
    elements.btnViewTable.classList.toggle('active', mode === 'table');
    elements.btnViewCovers.classList.toggle('active', mode === 'covers');
    elements.monoDisplay.style.display = mode === 'mono' ? 'block' : 'none';
    elements.tableDisplay.style.display = mode === 'table' ? 'table' : 'none';
    elements.coversDisplay.style.display = mode === 'covers' ? 'grid' : 'none';
    renderResults();
  }

  elements.btnViewMono.addEventListener('click', () => setViewMode('mono'));
  elements.btnViewTable.addEventListener('click', () => setViewMode('table'));
  elements.btnViewCovers.addEventListener('click', () => setViewMode('covers'));

  // --- Initialize Options from Library ---
  function populateFilterOptions() {
    const lib = state.library;

    // 1. Record Types
    const types = ['Any', ...lib.getUniqueTypes()];
    elements.typeSelect.innerHTML = types.map(t => `<option value="${t}">${t}</option>`).join('');
    elements.typeSelect.value = 'Any';

    // 2. Year limits
    elements.yearStartInput.placeholder = String(lib.minYear);
    elements.yearEndInput.placeholder = String(lib.maxYear);
    elements.yearStartInput.value = '';
    elements.yearEndInput.value = '';
  }

  // --- Rating Slider Feedback ---
  function updateRatingLabel() {
    const val = parseFloat(elements.ratingSlider.value);
    const op = elements.ratingOpSelect.value;
    if (val === 0.0) {
      elements.ratingFeedbackLabel.textContent = 'Min Rating: 0.0 (Disabled)';
    } else {
      elements.ratingFeedbackLabel.textContent = `Rating Criteria: ${op} ${val.toFixed(1)}`;
    }
  }

  elements.ratingSlider.addEventListener('input', updateRatingLabel);
  elements.ratingOpSelect.addEventListener('change', updateRatingLabel);

  // --- Modals Management (Genre, Language & Quick Artist) ---
  function openModal(modalEl) {
    modalEl.classList.add('open');
    modalEl.setAttribute('aria-hidden', 'false');
    const searchInput = modalEl.querySelector('.modal-search input');
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
  }

  function closeModal(modalEl) {
    modalEl.classList.remove('open');
    modalEl.setAttribute('aria-hidden', 'true');
  }

  // Backdrop click and ESC listener
  document.querySelectorAll('.modal-backdrop').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal);
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.open').forEach(closeModal);
    }
  });

  // --- Genre Modal ---
  function renderGenreOptions(filterText = '') {
    const genres = ['Any', ...state.library.getUniqueGenres()];
    const query = filterText.trim().toLowerCase();
    const filtered = query ? genres.filter(g => g.toLowerCase().includes(query)) : genres;

    elements.genreOptionsList.innerHTML = filtered.map(genre => `
      <button type="button" class="btn-option-item ${state.selectedGenre === genre ? 'selected' : ''}" data-val="${genre}">
        ${genre}
      </button>
    `).join('');

    elements.genreOptionsList.querySelectorAll('.btn-option-item').forEach(btn => {
      btn.addEventListener('click', () => {
        selectGenre(btn.dataset.val);
        closeModal(elements.genreModal);
      });
    });
  }

  function selectGenre(genre) {
    state.selectedGenre = genre;
    elements.selectedGenreLabel.textContent = genre;
  }

  elements.btnOpenGenreModal.addEventListener('click', () => {
    renderGenreOptions();
    openModal(elements.genreModal);
  });
  elements.btnCloseGenreModal.addEventListener('click', () => closeModal(elements.genreModal));
  elements.genreSearchInput.addEventListener('input', (e) => renderGenreOptions(e.target.value));

  // --- Language Modal ---
  function renderLangOptions(filterText = '') {
    const langs = ['Any', ...state.library.getUniqueLanguages()];
    const query = filterText.trim().toLowerCase();
    const filtered = query ? langs.filter(l => l.toLowerCase().includes(query)) : langs;

    elements.langOptionsList.innerHTML = filtered.map(lang => `
      <button type="button" class="btn-option-item ${state.selectedLanguage === lang ? 'selected' : ''}" data-val="${lang}">
        ${lang}
      </button>
    `).join('');

    elements.langOptionsList.querySelectorAll('.btn-option-item').forEach(btn => {
      btn.addEventListener('click', () => {
        selectLanguage(btn.dataset.val);
        closeModal(elements.langModal);
      });
    });
  }

  function selectLanguage(lang) {
    state.selectedLanguage = lang;
    elements.selectedLangLabel.textContent = lang;
  }

  elements.btnOpenLangModal.addEventListener('click', () => {
    renderLangOptions();
    openModal(elements.langModal);
  });
  elements.btnCloseLangModal.addEventListener('click', () => closeModal(elements.langModal));
  elements.langSearchInput.addEventListener('input', (e) => renderLangOptions(e.target.value));

  // --- Quick Artist Modal ---
  function renderArtistOptions(filterText = '') {
    const artists = state.library.getUniqueArtists();
    const query = filterText.trim().toLowerCase();
    const filtered = query ? artists.filter(a => a.toLowerCase().includes(query)) : artists;

    if (filtered.length === 0) {
      elements.artistOptionsList.innerHTML = '<div style="padding: 12px; color: var(--text-muted); text-align: center;">No matching artists found</div>';
      return;
    }

    elements.artistOptionsList.innerHTML = filtered.map(artist => `
      <button type="button" class="btn-option-item ${elements.artistInput.value.trim().toLowerCase() === artist.toLowerCase() ? 'selected' : ''}" data-val="${artist}">
        ${artist}
      </button>
    `).join('');

    elements.artistOptionsList.querySelectorAll('.btn-option-item').forEach(btn => {
      btn.addEventListener('click', () => {
        elements.artistInput.value = btn.dataset.val;
        closeModal(elements.artistModal);
        applyFilters();
      });
    });
  }

  elements.btnOpenArtistsModal.addEventListener('click', () => {
    if (state.library.records.length === 0) {
      return;
    }
    renderArtistOptions();
    openModal(elements.artistModal);
  });
  elements.btnCloseArtistModal.addEventListener('click', () => closeModal(elements.artistModal));
  elements.artistSearchInput.addEventListener('input', (e) => renderArtistOptions(e.target.value));

  // --- Filter Application ---
  function getActiveFilterCriteria() {
    const filters = {};

    const artist = elements.artistInput.value.trim();
    if (artist) filters.artist = artist;

    const title = elements.titleInput.value.trim();
    if (title) filters.title = title;

    if (state.selectedGenre && state.selectedGenre !== 'Any') {
      filters.genre = state.selectedGenre;
    }

    if (state.selectedLanguage && state.selectedLanguage !== 'Any') {
      filters.language = state.selectedLanguage;
    }

    const typeVal = elements.typeSelect.value;
    if (typeVal && typeVal !== 'Any') {
      filters.type = typeVal;
    }

    // Year Range
    const startStr = elements.yearStartInput.value.trim();
    const endStr = elements.yearEndInput.value.trim();
    const startYear = startStr ? parseInt(startStr, 10) : state.library.minYear;
    const endYear = endStr ? parseInt(endStr, 10) : state.library.maxYear;

    if (!isNaN(startYear) && !isNaN(endYear)) {
      filters.year = [startYear, endYear];
      filters.hasYearCustom = Boolean(startStr || endStr);
    }

    // Rating
    const ratingVal = parseFloat(elements.ratingSlider.value);
    if (ratingVal > 0.0) {
      filters.rating = {
        val: ratingVal,
        op: elements.ratingOpSelect.value,
        truncate: false
      };
    }

    return filters;
  }

  function applyFilters() {
    const filters = getActiveFilterCriteria();
    state.currentRecords = state.library.applyFilters(filters);
    state.selectedRowIndex = null;
    renderResults();
    renderActiveFilterBadges(filters);
  }

  function clearAllFilters() {
    elements.artistInput.value = '';
    elements.titleInput.value = '';
    selectGenre('Any');
    selectLanguage('Any');
    elements.typeSelect.value = 'Any';
    elements.yearStartInput.value = '';
    elements.yearEndInput.value = '';
    elements.ratingSlider.value = 0;
    elements.ratingOpSelect.value = '>=';
    updateRatingLabel();

    state.currentRecords = [...state.library.records];
    state.selectedRowIndex = null;
    renderResults();
    renderActiveFilterBadges({});
  }

  elements.btnApplyFilters.addEventListener('click', applyFilters);
  elements.btnClearFilters.addEventListener('click', clearAllFilters);

  // Trigger apply on Enter key in text inputs
  [elements.artistInput, elements.titleInput, elements.yearStartInput, elements.yearEndInput].forEach(inp => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyFilters();
    });
  });

  // --- Active Filter Tags ---
  function renderActiveFilterBadges(filters) {
    const tags = [];

    if (filters.artist) {
      tags.push({ label: `Artist: ${filters.artist}`, clear: () => { elements.artistInput.value = ''; applyFilters(); } });
    }
    if (filters.title) {
      tags.push({ label: `Title: ${filters.title}`, clear: () => { elements.titleInput.value = ''; applyFilters(); } });
    }
    if (filters.genre) {
      tags.push({ label: `Genre: ${filters.genre}`, clear: () => { selectGenre('Any'); applyFilters(); } });
    }
    if (filters.language) {
      tags.push({ label: `Lang: ${filters.language}`, clear: () => { selectLanguage('Any'); applyFilters(); } });
    }
    if (filters.type) {
      tags.push({ label: `Type: ${filters.type}`, clear: () => { elements.typeSelect.value = 'Any'; applyFilters(); } });
    }
    if (filters.hasYearCustom && filters.year) {
      tags.push({ label: `Year: ${filters.year[0]}-${filters.year[1]}`, clear: () => { elements.yearStartInput.value = ''; elements.yearEndInput.value = ''; applyFilters(); } });
    }
    if (filters.rating) {
      tags.push({ label: `Rating ${filters.rating.op} ${filters.rating.val}`, clear: () => { elements.ratingSlider.value = 0; updateRatingLabel(); applyFilters(); } });
    }

    elements.activeFilterTags.innerHTML = tags.map((t, idx) => `
      <span class="filter-tag">
        ${t.label}
        <span class="tag-remove" data-idx="${idx}">&times;</span>
      </span>
    `).join('');

    elements.activeFilterTags.querySelectorAll('.tag-remove').forEach(rm => {
      rm.addEventListener('click', () => {
        const idx = parseInt(rm.dataset.idx, 10);
        if (tags[idx]) tags[idx].clear();
      });
    });
  }

  // --- Results Rendering ---
  function renderResults() {
    const total = state.library.records.length;
    const count = state.currentRecords.length;

    // Update Header Bar
    if (total === 0) {
      elements.statsText.textContent = 'Loading library...';
    } else {
      elements.statsText.textContent = `Showing ${count} of ${total} records`;
    }

    if (total === 0) {
      elements.monoDisplay.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">💿</div>
          <h3>Loading albums...</h3>
            <p>Please wait while the music library is being loaded</p>
        </div>
      `;
      elements.tableBody.innerHTML = '';
      elements.coversDisplay.innerHTML = '';
      return;
    }

    if (count === 0) {
      const emptyHtml = `
        <div class="empty-state">
          <div class="empty-state-icon">🔍</div>
          <h3>No records found</h3>
          <p>No albums match your current active filters. Try loosening your search criteria.</p>
        </div>
      `;
      elements.monoDisplay.innerHTML = emptyHtml;
      elements.coversDisplay.innerHTML = emptyHtml;
      elements.tableBody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 40px; color: var(--text-muted);">No records found matching filters.</td></tr>`;
      return;
    }

    if (state.viewMode === 'mono') {
      renderMonospaceView();
    } else if (state.viewMode === 'covers') {
      renderCoversView();
    } else {
      renderTableView();
    }
  }

  // --- Album Covers ---
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  // < 5 red · 5–7 yellow · 7–8 light green · 8–9 green · 9–10 blue · 10 lilac
  function ratingClassFor(rating) {
    if (rating >= 10.0) return 'rating-perfect';
    if (rating >= 9.0) return 'rating-great';
    if (rating >= 8.0) return 'rating-verygood';
    if (rating >= 7.0) return 'rating-good';
    if (rating >= 5.0) return 'rating-ok';
    return 'rating-bad';
  }

  function coverImgHtml(url, size, record) {
    const alt = escapeHtml(`${record.title} — ${record.creator}`);
    return `<img src="${escapeHtml(CoverArt.sized(url, size))}" alt="${alt}" loading="lazy" decoding="async">`;
  }

  /**
   * Cover slot: an <img> when the URL is known, otherwise a placeholder that
   * gets filled once the online lookup finishes (see observePendingCovers).
   */
  function coverHtml(record, size, extraClass = '') {
    const url = CoverArt.lookup(record);
    const stateClass = url ? '' : (url === null ? 'no-cover' : 'pending-cover');
    return `
      <div class="cover ${extraClass} ${stateClass}" data-cover-key="${escapeHtml(CoverArt.keyFor(record))}" data-cover-size="${size}">
        ${url ? coverImgHtml(url, size, record) : ''}
      </div>`;
  }

  function fillCoverSlots(record, url) {
    const key = CoverArt.keyFor(record);
    document.querySelectorAll('.cover.pending-cover').forEach(slot => {
      if (slot.dataset.coverKey !== key) return;
      slot.classList.remove('pending-cover');
      if (url) {
        slot.innerHTML = coverImgHtml(url, slot.dataset.coverSize, record);
      } else {
        slot.classList.add('no-cover');
      }
    });
  }

  // Only look up covers that scroll into view, so the online API is used sparingly.
  const coverObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        coverObserver.unobserve(entry.target);
        const record = state.coverRecordByKey.get(entry.target.dataset.coverKey);
        if (record) CoverArt.request(record).then(url => fillCoverSlots(record, url));
      });
    }, { rootMargin: '300px' })
    : null;

  function observePendingCovers(container) {
    if (!coverObserver) return;
    coverObserver.disconnect();
    container.querySelectorAll('.cover.pending-cover').forEach(slot => coverObserver.observe(slot));
  }

  // Broken image URL → show the placeholder instead.
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img && img.tagName === 'IMG' && img.parentElement && img.parentElement.classList.contains('cover')) {
      img.parentElement.classList.add('no-cover');
      img.remove();
    }
  }, true);

  function openAlbumModal(record) {
    const url = CoverArt.lookup(record);
    const genresHtml = record.genres.map(g => `<span class="genre-tag-pill">${escapeHtml(g)}</span>`).join('');
    const meta = [record.recordType, record.year || null, record.language].filter(Boolean).map(escapeHtml).join(' · ');

    elements.albumModalTitle.textContent = record.title;
    elements.albumModalBody.innerHTML = `
      <div class="cover cover-large ${url ? '' : (url === null ? 'no-cover' : 'pending-cover')}" data-cover-key="${escapeHtml(CoverArt.keyFor(record))}" data-cover-size="1000">
        ${url ? coverImgHtml(url, 1000, record) : ''}
      </div>
      <div class="album-modal-info">
        <div class="album-modal-artist">${escapeHtml(record.creator)}</div>
        <div class="album-modal-meta">${meta}</div>
        <div class="album-modal-genres">${genresHtml}</div>
        <span class="rating-badge ${ratingClassFor(record.rating)}">${(record.rating || 0).toFixed(2)} / 10</span>
      </div>
    `;
    if (url === undefined) CoverArt.request(record).then(found => fillCoverSlots(record, found));
    openModal(elements.albumModal);
  }

  elements.btnCloseAlbumModal.addEventListener('click', () => closeModal(elements.albumModal));

  // 1. Monospace DataFrame View
  function renderMonospaceView() {
    const lines = state.library.toDataFrameString(state.currentRecords);
    if (!Array.isArray(lines) || lines.length === 0) return;

    let html = `<div class="monospace-row header-row">${lines[0]}</div>`;
    for (let i = 1; i < lines.length; i++) {
      const isSelected = state.selectedRowIndex === (i - 1);
      html += `<div class="monospace-row ${isSelected ? 'selected' : ''}" data-idx="${i - 1}">${lines[i]}</div>`;
    }

    elements.monoDisplay.innerHTML = html;

    // Attach row selection click handlers
    elements.monoDisplay.querySelectorAll('.monospace-row:not(.header-row)').forEach(rowEl => {
      rowEl.addEventListener('click', () => {
        const idx = parseInt(rowEl.dataset.idx, 10);
        state.selectedRowIndex = state.selectedRowIndex === idx ? null : idx;
        renderMonospaceView();
      });
    });
  }

  // 2. Interactive Data Table View
  function renderTableView() {
    elements.tableBody.innerHTML = state.currentRecords.map((r, idx) => {
      const isSelected = state.selectedRowIndex === idx;
      const ratingClass = ratingClassFor(r.rating);

      const genresHtml = r.genres.map(g => `<span class="genre-tag-pill">${g}</span>`).join('');

      return `
        <tr class="${isSelected ? 'selected' : ''}" data-idx="${idx}">
          <td style="color: var(--text-muted);">${idx + 1}</td>
          <td class="cover-col" title="Show cover">${coverHtml(r, 120, 'cover-thumb')}</td>
          <td style="font-weight: 600; color: var(--text-primary);">${r.title}</td>
          <td>${r.creator}</td>
          <td>${r.recordType}</td>
          <td>${genresHtml}</td>
          <td>${r.language}</td>
          <td style="text-align: right;">${r.year || '-'}</td>
          <td style="text-align: right;"><span class="rating-badge ${ratingClass}">${(r.rating || 0).toFixed(2)}</span></td>
        </tr>
      `;
    }).join('');

    elements.tableBody.querySelectorAll('tr').forEach(tr => {
      tr.addEventListener('click', (e) => {
        const idx = parseInt(tr.dataset.idx, 10);
        if (e.target.closest('.cover-col')) {
          openAlbumModal(state.currentRecords[idx]);
          return;
        }
        state.selectedRowIndex = state.selectedRowIndex === idx ? null : idx;
        renderTableView();
      });
    });

    observePendingCovers(elements.tableBody);
  }

  // 3. Album Covers Grid View
  function renderCoversView() {
    elements.coversDisplay.innerHTML = state.currentRecords.map((r, idx) => `
      <button type="button" class="album-card" data-idx="${idx}" title="${escapeHtml(`${r.title} — ${r.creator}`)}">
        ${coverHtml(r, 400, 'cover-card')}
        <span class="album-card-info">
          <span class="album-card-title">${escapeHtml(r.title)}</span>
          <span class="album-card-artist">${escapeHtml(r.creator)}</span>
          <span class="album-card-meta">
            <span>${escapeHtml([r.year || null, r.recordType].filter(Boolean).join(' · '))}</span>
            <span class="rating-badge ${ratingClassFor(r.rating)}">${(r.rating || 0).toFixed(1)}</span>
          </span>
        </span>
      </button>
    `).join('');

    elements.coversDisplay.querySelectorAll('.album-card').forEach(card => {
      card.addEventListener('click', () => openAlbumModal(state.currentRecords[parseInt(card.dataset.idx, 10)]));
    });

    observePendingCovers(elements.coversDisplay);
  }

  // Table Column Sorting
  document.querySelectorAll('.table-view th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.sort;
      if (state.sortCol === col) {
        state.sortAsc = !state.sortAsc;
      } else {
        state.sortCol = col;
        state.sortAsc = true;
      }

      state.currentRecords.sort((a, b) => {
        let valA = a[col];
        let valB = b[col];
        if (col === 'index') return 0;
        if (typeof valA === 'string') {
          return state.sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        valA = valA || 0;
        valB = valB || 0;
        return state.sortAsc ? valA - valB : valB - valA;
      });

      renderTableView();
    });
  });

  // --- Library loading (Google Drive via Apps Script proxy, or local Excel) ---

  async function fetchFromDriveProxy(proxyUrl) {
    const url = proxyUrl + (proxyUrl.includes('?') ? '&' : '?') + 't=' + Date.now();
    const resp = await fetch(url, { cache: 'no-cache', redirect: 'follow' });
    if (!resp.ok) {
      throw new Error(`Drive proxy HTTP ${resp.status}`);
    }
    const payload = await resp.json();
    if (!payload || !payload.ok) {
      throw new Error((payload && payload.error) || 'Drive proxy returned an invalid response');
    }
    if (!payload.rows || !Array.isArray(payload.rows)) {
      throw new Error('Drive proxy did not return sheet rows (update Code.gs and redeploy)');
    }
    return {
      rows: payload.rows,
      fileName: payload.name || 'Albums List',
      source: 'Google Drive'
    };
  }

  function showLoadError(err) {
    console.error('Error loading library:', err);
    elements.statsText.textContent = 'Error loading library';
    elements.monoDisplay.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">⚠️</div>
        <h3>Could not load album library</h3>
        <p>${err.message}</p>
        <p style="margin-top: 10px; font-size: 0.85rem; color: var(--text-muted);">
          Check <code>driveProxyUrl</code> in <code>js/config.js</code> and that the Apps Script deployment is active (see README).
        </p>
      </div>
    `;
  }

  async function loadLibrary() {
    elements.statsText.textContent = 'Loading library...';
    const cfg = window.APP_CONFIG || {};
    const proxyUrl = (cfg.driveProxyUrl || '').trim();

    if (!proxyUrl) {
      showLoadError(new Error('driveProxyUrl is empty in js/config.js'));
      return;
    }

    try {
      elements.statsText.textContent = 'Downloading from Google Drive...';
      const [loaded] = await Promise.all([fetchFromDriveProxy(proxyUrl), CoverArt.init()]);
      state.library.loadFromRows(loaded.rows, loaded.fileName);
      state.coverRecordByKey = new Map(state.library.records.map(r => [CoverArt.keyFor(r), r]));
      populateFilterOptions();
      clearAllFilters();
      console.info(`Library loaded from ${loaded.source}: ${loaded.fileName}`);
    } catch (err) {
      showLoadError(err);
    }
  }

  loadLibrary();
});
