import { App, Modal, Notice, Plugin, TFile } from 'obsidian';

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

class QuickCaptureModal extends Modal {
	constructor(app: App) {
		super(app);
	}

	onOpen() {
		const { contentEl } = this;
		this.modalEl.addClass('quick-capture-modal');

		contentEl.createEl('h2', { text: 'Quick Capture', cls: 'quick-capture-title' });

		const textarea = contentEl.createEl('textarea', {
			cls: 'quick-capture-textarea',
			attr: {
				placeholder: 'Write something to add to today\'s daily note…',
				rows: '7',
				autofocus: 'true',
			},
		});

		const footer = contentEl.createDiv({ cls: 'quick-capture-footer' });
		const hint = footer.createSpan({ cls: 'quick-capture-hint', text: 'Ctrl+Enter to send' });
		const sendBtn = footer.createEl('button', { text: 'Send', cls: 'mod-cta quick-capture-send-btn' });

		const handleSend = async () => {
			const text = textarea.value.trim();
			if (!text) {
				new Notice('Nothing to capture — type something first.');
				return;
			}
			await this.appendToDailyNote(text);
			this.close();
		};

		sendBtn.addEventListener('click', handleSend);

		textarea.addEventListener('keydown', async (e: KeyboardEvent) => {
			if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				await handleSend();
			}
		});

		// Autofocus with a small delay to beat Obsidian's focus management
		setTimeout(() => textarea.focus(), 60);
	}

	onClose() {
		this.contentEl.empty();
	}

	// -------------------------------------------------------------------------
	// Daily note helpers
	// -------------------------------------------------------------------------

	private getDailyNoteSettings(): { folder: string; format: string } {
		try {
			// Core "Daily notes" plugin exposes its options here
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const plugin = (this.app as any).internalPlugins?.plugins?.['daily-notes']?.instance;
			const folder: string = plugin?.options?.folder ?? '';
			const format: string = plugin?.options?.format ?? 'YYYY-MM-DD';
			return { folder, format };
		} catch {
			return { folder: '', format: 'YYYY-MM-DD' };
		}
	}

	private getDailyNotePath(): string {
		const { folder, format } = this.getDailyNoteSettings();
		// `window.moment` is always available inside Obsidian
		const filename = window.moment().format(format) + '.md';
		return folder ? `${folder}/${filename}` : filename;
	}

	private async ensureFolderExists(folderPath: string): Promise<void> {
		if (!folderPath) return;
		// Use adapter.exists() — more reliable than getAbstractFileByPath,
		// which can return null for folders not yet indexed by Obsidian.
		const exists = await this.app.vault.adapter.exists(folderPath);
		if (!exists) {
			try {
				await this.app.vault.createFolder(folderPath);
			} catch (err) {
				// Guard against a race condition where the folder was created
				// between our check and the createFolder call.
				if (!String(err).toLowerCase().includes('already exists')) {
					throw err;
				}
			}
		}
	}

	private async appendToDailyNote(text: string): Promise<void> {
		const notePath = this.getDailyNotePath();
		let file = this.app.vault.getAbstractFileByPath(notePath);

		if (!file) {
			// Create the daily note if it doesn't exist yet
			try {
				const { folder } = this.getDailyNoteSettings();
				await this.ensureFolderExists(folder);
				file = await this.app.vault.create(notePath, '');
			} catch (err) {
				new Notice(`Quick Capture: could not create daily note.\n${err}`);
				return;
			}
		}

		if (!(file instanceof TFile)) {
			new Notice('Quick Capture: daily note path points to a folder, not a file.');
			return;
		}

		const existing = await this.app.vault.read(file);
		// Append with a blank line separator when the note already has content
		const newContent = existing.length > 0
			? existing.trimEnd() + '\n\n' + text
			: text;

		await this.app.vault.modify(file, newContent);
		new Notice('Captured to today\'s daily note ✓');
	}
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

export default class QuickCapturePlugin extends Plugin {
	async onload() {
		this.addCommand({
			id: 'open-quick-capture',
			name: 'Open quick capture',
			callback: () => {
				new QuickCaptureModal(this.app).open();
			},
		});
	}

	onunload() {}
}
