/*
 * Quick Capture — Obsidian Plugin  v1.2.0
 * Drop main.js + manifest.json + styles.css into
 *   <vault>/.obsidian/plugins/quick-capture/
 */

'use strict';

var obsidian = require('obsidian');

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

class QuickCaptureModal extends obsidian.Modal {
	constructor(app) {
		super(app);
		this.suggestions = [];
		this.selectedIdx = -1;
		this.triggerPos  = -1;
		this.triggerType = null;
		this.suggEl      = null; // mounted on document.body to escape modal clipping
	}

	onOpen() {
		const { contentEl } = this;
		this.modalEl.addClass('quick-capture-modal');

		contentEl.createEl('h2', { text: 'Quick Capture', cls: 'quick-capture-title' });

		const wrap     = contentEl.createDiv({ cls: 'quick-capture-editor-wrap' });
		const textarea = wrap.createEl('textarea', {
			cls: 'quick-capture-textarea',
			attr: { placeholder: "Write something to add to today's daily note…", rows: '7' },
		});

		// Mount the suggestion list on body so it's never clipped by the modal
		this.suggEl = document.body.createDiv({ cls: 'quick-capture-suggestions' });
		const suggEl = this.suggEl;

		const footer  = contentEl.createDiv({ cls: 'quick-capture-footer' });
		footer.createSpan({ cls: 'quick-capture-hint', text: '[[ links  ·  # tags  ·  Ctrl+Enter send' });
		const sendBtn = footer.createEl('button', { text: 'Send', cls: 'mod-cta quick-capture-send-btn' });

		// ------------------------------------------------------------------
		// Position the floating suggestion list beneath (or above) the textarea
		// ------------------------------------------------------------------

		const positionSuggestions = () => {
			const rect      = textarea.getBoundingClientRect();
			const GAP       = 4;
			const MAX_H     = 220;
			const spaceBelow = window.innerHeight - rect.bottom - GAP;
			const spaceAbove = rect.top - GAP;

			suggEl.style.left  = rect.left + 'px';
			suggEl.style.width = rect.width + 'px';

			if (spaceBelow >= 80 || spaceBelow >= spaceAbove) {
				// Show below
				suggEl.style.top       = (rect.bottom + GAP) + 'px';
				suggEl.style.bottom    = 'auto';
				suggEl.style.maxHeight = Math.min(MAX_H, spaceBelow) + 'px';
			} else {
				// Flip above
				suggEl.style.bottom    = (window.innerHeight - rect.top + GAP) + 'px';
				suggEl.style.top       = 'auto';
				suggEl.style.maxHeight = Math.min(MAX_H, spaceAbove) + 'px';
			}
		};

		// ------------------------------------------------------------------
		// Suggestion helpers
		// ------------------------------------------------------------------

		const hideSuggestions = () => {
			suggEl.empty();
			suggEl.style.display = 'none';
			this.suggestions = [];
			this.selectedIdx = -1;
			this.triggerPos  = -1;
			this.triggerType = null;
		};

		const setSelected = (idx) => {
			const items = suggEl.querySelectorAll('.quick-capture-suggestion-item');
			items.forEach((el, i) => el.classList.toggle('is-selected', i === idx));
			if (items[idx]) items[idx].scrollIntoView({ block: 'nearest' });
			this.selectedIdx = idx;
		};

		const renderSuggestions = (items) => {
			suggEl.empty();
			this.suggestions = items;

			if (items.length === 0) { suggEl.style.display = 'none'; return; }

			items.forEach((item, i) => {
				const el = suggEl.createDiv({ cls: 'quick-capture-suggestion-item' });
				el.setText(item.label);
				el.addEventListener('mousedown', (e) => {
					e.preventDefault(); // keep textarea focused
					applySuggestion(items[i]);
				});
			});

			positionSuggestions();
			suggEl.style.display = 'block';
			setSelected(0);
		};

		const applySuggestion = (item) => {
			const val    = textarea.value;
			const cursor = textarea.selectionStart;
			const before = val.slice(0, this.triggerPos);
			const after  = val.slice(cursor);
			textarea.value = before + item.insert + after;
			const pos = before.length + item.insert.length;
			textarea.setSelectionRange(pos, pos);
			hideSuggestions();
			textarea.focus();
		};

		// ------------------------------------------------------------------
		// Autocomplete matching
		// ------------------------------------------------------------------

		const getSuggestions = () => {
			const val    = textarea.value;
			const cursor = textarea.selectionStart;
			const before = val.slice(0, cursor);

			// [[ backlink trigger
			const linkMatch = before.match(/\[\[([^\]\n]*)$/);
			if (linkMatch) {
				this.triggerType = 'link';
				this.triggerPos  = cursor - linkMatch[0].length;
				const query      = linkMatch[1].toLowerCase();
				const files      = this.app.vault.getMarkdownFiles();
				const results    = files
					.filter(f => f.basename.toLowerCase().includes(query))
					.sort((a, b) => {
						const ap = a.basename.toLowerCase().startsWith(query);
						const bp = b.basename.toLowerCase().startsWith(query);
						if (ap !== bp) return ap ? -1 : 1;
						return a.basename.localeCompare(b.basename);
					})
					.slice(0, 8)
					.map(f => {
						const label = f.parent && f.parent.path !== '/'
							? `${f.basename}  ${f.parent.path}`
							: f.basename;
						return { label, insert: `[[${f.basename}]]` };
					});
				renderSuggestions(results);
				return;
			}

			// # tag trigger (must follow start-of-line or whitespace)
			const tagMatch = before.match(/(^|[\s\n])#(\S*)$/);
			if (tagMatch) {
				this.triggerType = 'tag';
				this.triggerPos  = cursor - ('#' + tagMatch[2]).length;
				const query      = tagMatch[2].toLowerCase();
				const allTags    = Object.keys(this.app.metadataCache.getTags() || {});
				const results    = allTags
					.filter(t => {
						const bare = t.startsWith('#') ? t.slice(1) : t;
						return bare.toLowerCase().includes(query);
					})
					.sort((a, b) => {
						const ab = (a.startsWith('#') ? a.slice(1) : a).toLowerCase();
						const bb = (b.startsWith('#') ? b.slice(1) : b).toLowerCase();
						if (ab.startsWith(query) !== bb.startsWith(query))
							return ab.startsWith(query) ? -1 : 1;
						return a.localeCompare(b);
					})
					.slice(0, 8)
					.map(t => {
						const tag = t.startsWith('#') ? t : `#${t}`;
						return { label: tag, insert: tag };
					});
				renderSuggestions(results);
				return;
			}

			hideSuggestions();
		};

		// ------------------------------------------------------------------
		// Event wiring
		// ------------------------------------------------------------------

		const handleSend = async () => {
			const text = textarea.value.trim();
			if (!text) { new obsidian.Notice('Nothing to capture — type something first.'); return; }
			await this.appendToDailyNote(text);
			this.close();
		};

		textarea.addEventListener('input', getSuggestions);

		// Reposition if the window is resized or scrolled while open
		const reposition = () => { if (suggEl.style.display !== 'none') positionSuggestions(); };
		window.addEventListener('resize', reposition);
		window.addEventListener('scroll', reposition, true);
		this._cleanupListeners = () => {
			window.removeEventListener('resize', reposition);
			window.removeEventListener('scroll', reposition, true);
		};

		textarea.addEventListener('keydown', async (e) => {
			if (this.suggestions.length > 0) {
				if (e.key === 'ArrowDown') {
					e.preventDefault();
					setSelected((this.selectedIdx + 1) % this.suggestions.length);
					return;
				}
				if (e.key === 'ArrowUp') {
					e.preventDefault();
					setSelected((this.selectedIdx - 1 + this.suggestions.length) % this.suggestions.length);
					return;
				}
				if (e.key === 'Tab' || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey)) {
					e.preventDefault();
					if (this.selectedIdx >= 0) applySuggestion(this.suggestions[this.selectedIdx]);
					return;
				}
				if (e.key === 'Escape') {
					e.stopPropagation();
					hideSuggestions();
					return;
				}
			}

			if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				await handleSend();
			}
		});

		sendBtn.addEventListener('click', handleSend);
		setTimeout(() => textarea.focus(), 60);
	}

	onClose() {
		// Remove the body-mounted suggestion list and global listeners
		if (this.suggEl) { this.suggEl.remove(); this.suggEl = null; }
		if (this._cleanupListeners) { this._cleanupListeners(); this._cleanupListeners = null; }
		this.contentEl.empty();
	}

	// -------------------------------------------------------------------------
	// Daily note helpers
	// -------------------------------------------------------------------------

	getDailyNoteSettings() {
		try {
			const plugin    = this.app.internalPlugins?.plugins?.['daily-notes']?.instance;
			const rawFolder = plugin?.options?.folder ?? '';
			const folder    = rawFolder.replace(/^\/+|\/+$/g, '').trim();
			const format    = plugin?.options?.format || 'YYYY-MM-DD';
			return { folder, format };
		} catch (_) {
			return { folder: '', format: 'YYYY-MM-DD' };
		}
	}

	getDailyNotePath() {
		const { folder, format } = this.getDailyNoteSettings();
		const filename = window.moment().format(format) + '.md';
		return folder ? `${folder}/${filename}` : filename;
	}

	async ensureFolderExists(folderPath) {
		if (!folderPath) return;
		const exists = await this.app.vault.adapter.exists(folderPath);
		if (!exists) {
			try {
				await this.app.vault.createFolder(folderPath);
			} catch (err) {
				if (!String(err).toLowerCase().includes('already exists')) throw err;
			}
		}
	}

	async appendToDailyNote(text) {
		const notePath = this.getDailyNotePath();
		let file = this.app.vault.getAbstractFileByPath(notePath);

		if (!file) {
			try {
				const { folder } = this.getDailyNoteSettings();
				await this.ensureFolderExists(folder);
				file = await this.app.vault.create(notePath, '');
			} catch (err) {
				new obsidian.Notice(`Quick Capture: could not create daily note.\n${err}`);
				return;
			}
		}

		if (!(file instanceof obsidian.TFile)) {
			new obsidian.Notice('Quick Capture: daily note path points to a folder, not a file.');
			return;
		}

		const existing   = await this.app.vault.read(file);
		const newContent = existing.length > 0
			? existing.trimEnd() + '\n\n' + text
			: text;

		await this.app.vault.modify(file, newContent);
		new obsidian.Notice("Captured to today's daily note ✓");
	}
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

class QuickCapturePlugin extends obsidian.Plugin {
	async onload() {
		this.addCommand({
			id: 'open-quick-capture',
			name: 'Open quick capture',
			callback: () => new QuickCaptureModal(this.app).open(),
		});
	}
	onunload() {}
}

module.exports = QuickCapturePlugin;
