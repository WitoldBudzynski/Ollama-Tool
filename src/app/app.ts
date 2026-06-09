import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

type AnyRecord = Record<string, unknown>;

type OverviewResponse = {
  health?: {
    ok: boolean;
    host: string;
    error?: string;
  };
  version?: {
    version?: string;
  };
  models?: OllamaModel[];
  running?: RunningModel[];
  log?: CommandLogEntry[];
};

type OllamaModel = {
  name: string;
  size?: number;
  modified_at?: string;
  digest?: string;
  details?: {
    family?: string;
    parameter_size?: string;
    quantization_level?: string;
  };
};

type RunningModel = {
  name: string;
  processor?: string;
  context_length?: number;
  size?: number;
  size_vram?: number;
  expires_at?: string;
  until?: string;
  details?: {
    parameter_size?: string;
  };
};

type ShowResponse = {
  model_info?: Record<string, unknown>;
  details?: Record<string, string>;
  modelfile?: string;
  parameters?: string;
  template?: string;
  system?: string;
  license?: string;
};

type CommandLogEntry = {
  id: string;
  at: string;
  command: string;
  ok: boolean;
  preview: string;
};

@Component({
  selector: 'app-root',
  imports: [CommonModule, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  private readonly http = inject(HttpClient);

  readonly defaultHost = 'http://127.0.0.1:11434';

  readonly overview = signal<OverviewResponse | null>(null);
  readonly models = signal<OllamaModel[]>([]);
  readonly running = signal<RunningModel[]>([]);
  readonly commandLog = signal<CommandLogEntry[]>([]);
  readonly selectedModel = signal('');
  readonly selectedDetails = signal<ShowResponse | null>(null);
  readonly detailVariants = signal<Record<string, string>>({});
  readonly activeDetailTab = signal('summary');
  readonly loading = signal(false);
  readonly serverActionPending = signal(false);
  readonly busyAction = signal('');
  readonly errorMessage = signal('');
  readonly successMessage = signal('');
  readonly promptOutput = signal('');

  readonly detailTabs = [
    { key: 'summary', label: 'Summary' },
    { key: 'modelfile', label: 'Modelfile' },
    { key: 'parameters', label: 'Parameters' },
    { key: 'template', label: 'Template' },
    { key: 'system', label: 'System' },
    { key: 'license', label: 'License' }
  ] as const;

  readonly promptForm = {
    model: '',
    prompt: '',
    system: '',
    format: '',
    keepAlive: '5m'
  };

  readonly pullForm = { name: '' };
  readonly pushForm = { name: '' };
  readonly copyForm = { source: '', destination: '' };
  readonly deleteForm = { name: '' };
  readonly createForm = {
    name: '',
    quantize: '',
    modelfile: 'FROM llama3.2\nSYSTEM You are concise and practical.'
  };

  readonly serverStatusLabel = computed(() =>
    this.overview()?.health?.ok ? 'Online' : 'Offline'
  );

  readonly activeDetailContent = computed(() => {
    const key = this.activeDetailTab();
    return this.detailVariants()[key] || 'Brak danych.';
  });

  constructor() {
    this.refreshAll();
  }

  refreshAll(): void {
    this.loading.set(true);
    this.errorMessage.set('');

    this.http.get<OverviewResponse>('/api/overview').subscribe({
      next: (response) => {
        this.overview.set(response);
        this.models.set(response.models || []);
        this.running.set(response.running || []);
        this.commandLog.set(response.log || []);

        if (!this.selectedModel() && this.models().length > 0) {
          this.selectModel(this.models()[0].name);
        }
      },
      error: (error) => this.handleError(error, 'Nie udało się pobrać stanu Ollamy.'),
      complete: () => this.loading.set(false)
    });
  }

  startServer(): void {
    this.serverActionPending.set(true);
    this.post('/api/server/start', {}, 'Uruchomiono `ollama serve`.', () => this.refreshAll(), () =>
      this.serverActionPending.set(false)
    );
  }

  selectModel(name: string): void {
    this.selectedModel.set(name);
    this.promptForm.model = name;
    this.copyForm.source = name;
    this.deleteForm.name = name;

    this.http.post<ShowResponse>('/api/models/show', { name }).subscribe({
      next: (details) => {
        this.selectedDetails.set(details);
        this.detailVariants.set({
          summary: JSON.stringify(
            {
              details: details.details,
              model_info: details.model_info
            },
            null,
            2
          ),
          modelfile: details.modelfile || 'Brak Modelfile.',
          parameters: details.parameters || 'Brak parametrów.',
          template: details.template || 'Brak template.',
          system: details.system || 'Brak system prompt.',
          license: details.license || 'Brak licencji.'
        });
      },
      error: (error) => this.handleError(error, `Nie udało się pobrać szczegółów modelu ${name}.`)
    });
  }

  setActiveDetailTab(tab: string): void {
    this.activeDetailTab.set(tab);
  }

  fillPromptModel(name: string): void {
    this.promptForm.model = name;
    this.selectedModel.set(name);
  }

  clearPromptOutput(): void {
    this.promptOutput.set('');
  }

  runPrompt(): void {
    this.withBusy('prompt', () =>
      this.post(
        '/api/models/generate',
        {
          model: this.promptForm.model,
          prompt: this.promptForm.prompt,
          system: this.promptForm.system || undefined,
          format: this.promptForm.format || undefined,
          keep_alive: this.promptForm.keepAlive || undefined
        },
        'Prompt wykonany.',
        (response: AnyRecord) => {
          this.promptOutput.set(String(response['response'] || response['message'] || 'Brak odpowiedzi.'));
          this.refreshAll();
        }
      )
    );
  }

  pullModel(): void {
    this.withBusy('pull', () =>
      this.post('/api/models/pull', { name: this.pullForm.name }, `Pobrano ${this.pullForm.name}.`, () =>
        this.refreshAll()
      )
    );
  }

  pushModel(): void {
    this.withBusy('push', () =>
      this.post('/api/models/push', { name: this.pushForm.name }, `Wysłano ${this.pushForm.name}.`)
    );
  }

  copyModel(): void {
    this.withBusy('copy', () =>
      this.post(
        '/api/models/copy',
        { source: this.copyForm.source, destination: this.copyForm.destination },
        `Skopiowano ${this.copyForm.source} do ${this.copyForm.destination}.`,
        () => this.refreshAll()
      )
    );
  }

  createModel(): void {
    this.withBusy('create', () =>
      this.post(
        '/api/models/create',
        {
          name: this.createForm.name,
          quantize: this.createForm.quantize || undefined,
          modelfile: this.createForm.modelfile
        },
        `Utworzono model ${this.createForm.name}.`,
        () => this.refreshAll()
      )
    );
  }

  deleteFromForm(): void {
    this.withBusy('delete-form', () => this.deleteModel(this.deleteForm.name, false, 'delete-form'));
  }

  deleteModel(name: string, manageBusy = true, busyKey = ''): void {
    const action = `delete:${name}`;
    const request = () =>
      this.http.delete<{ log?: CommandLogEntry[] }>(`/api/models/${encodeURIComponent(name)}`).subscribe({
        next: (response) => {
          this.successMessage.set(`Usunięto ${name}.`);
          this.commandLog.set(response.log || this.commandLog());
          this.refreshAll();
        },
        error: (error) => this.handleError(error, `Nie udało się usunąć ${name}.`),
        complete: () => {
          if (manageBusy) {
            this.busyAction.set('');
          } else if (busyKey) {
            this.busyAction.set('');
          }
        }
      });

    if (manageBusy) {
      this.withBusy(action, request);
      return;
    }

    request();
  }

  stopModel(name: string): void {
    this.withBusy(`stop:${name}`, () =>
      this.post('/api/models/stop', { name }, `Zatrzymano ${name}.`, () => this.refreshAll())
    );
  }

  private withBusy(action: string, task: () => void): void {
    this.busyAction.set(action);
    task();
  }

  private post(
    url: string,
    payload: AnyRecord,
    successMessage: string,
    onSuccess?: (response: AnyRecord) => void,
    onComplete?: () => void
  ): void {
    this.errorMessage.set('');

    this.http.post<AnyRecord>(url, payload).subscribe({
      next: (response) => {
        this.successMessage.set(successMessage);
        this.commandLog.set((response['log'] as CommandLogEntry[]) || this.commandLog());
        onSuccess?.(response);
      },
      error: (error) => this.handleError(error, 'Operacja nie powiodła się.'),
      complete: () => {
        this.busyAction.set('');
        onComplete?.();
      }
    });
  }

  private handleError(error: unknown, fallbackMessage: string): void {
    const response = error as { error?: { error?: string; message?: string } };
    const message = response.error?.error || response.error?.message || fallbackMessage;

    this.errorMessage.set(message);
    this.successMessage.set('');
    this.loading.set(false);
    this.busyAction.set('');
    this.serverActionPending.set(false);
  }
}
