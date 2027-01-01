import { z } from '@inkbrick/document';
import type { AnyCommand } from '../commands/Command';
import type { Dispatcher } from './Dispatcher';
import { builtinMetadata } from './builtinMetadata';

export interface CommandCapabilities {
  mutatesDocument: boolean;
  mutatesSelection: boolean;
  requiresSelection: boolean;
  requiresDOM: boolean;
  supportsHeadless: boolean;
  supportsPreview: boolean;
  supportsBatch: boolean;
  destructive: boolean;
  reversible: boolean;
}

export type CommandFilter = Partial<CommandCapabilities> & { category?: string };
export interface CommandExample {
  title: string;
  payload: z.core.util.JSONType;
}
export type JsonSchema = z.core.JSONSchema.JSONSchema;
export interface CommandDescriptor {
  id: string;
  version: number;
  title: string;
  description: string;
  category: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  capabilities: CommandCapabilities;
  examples?: readonly CommandExample[];
  deprecated?: boolean;
  replacement?: string;
}

/** Use validation-only schemas. Commands receive the original payload, without coercion. */
export interface CommandMetadata<T = unknown> extends Omit<
  CommandDescriptor,
  'id' | 'inputSchema'
> {
  input: z.ZodType<T>;
}

export type CommandValidation =
  | { ok: true }
  | { ok: false; errors: { code: string; path: (string | number)[]; message: string }[] };

function metadata(command: AnyCommand) {
  return command.metadata ?? command.blockCommand?.metadata ?? builtinMetadata(command);
}

/** Live view of a dispatcher, or a standalone catalog when constructed without one. */
export class CommandRegistry {
  private readonly local = new Map<string, AnyCommand>();
  private readonly detach?: () => void;

  constructor(private readonly dispatcher?: Dispatcher) {
    this.detach = dispatcher?.addGuard(({ type, payload }) => this.validate(type, payload).ok);
  }

  /** Stop enforcing input schemas on this dispatcher. */
  dispose(): void {
    this.detach?.();
  }

  private get commands() {
    return this.dispatcher?.commands ?? this.local;
  }

  register(command: AnyCommand): void {
    if (this.dispatcher) this.dispatcher.register(command);
    else this.local.set(command.type, command);
  }
  unregister(type: string): void {
    if (this.dispatcher) this.dispatcher.unregister(type);
    else this.local.delete(type);
  }
  has(type: string): boolean {
    return this.commands.has(type);
  }
  get(type: string): AnyCommand | undefined {
    return this.commands.get(type);
  }

  protected capabilitiesOf(id: string) {
    const command = this.get(id);
    return command && metadata(command)?.capabilities;
  }

  describe(id: string): CommandDescriptor | undefined {
    const command = this.get(id);
    const meta = command && metadata(command);
    if (!meta) return undefined;
    const { input, ...fields } = meta;
    return {
      ...structuredClone(fields),
      id,
      inputSchema: z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }),
    };
  }

  list(filter: CommandFilter = {}): CommandDescriptor[] {
    const { category, ...flags } = filter;
    const result: CommandDescriptor[] = [];
    for (const id of this.commands.keys()) {
      const descriptor = this.describe(id);
      if (!descriptor || (category !== undefined && category !== descriptor.category)) continue;
      if (
        (Object.keys(flags) as (keyof CommandCapabilities)[]).every(
          (key) => flags[key] === undefined || descriptor.capabilities[key] === flags[key],
        )
      )
        result.push(descriptor);
    }
    return result;
  }

  validate(id: string, payload: unknown): CommandValidation {
    const command = this.get(id);
    if (!command)
      return {
        ok: false,
        errors: [{ code: 'UNKNOWN_COMMAND', path: [], message: 'Unknown command ' + id }],
      };
    const parsed = metadata(command)?.input.safeParse(payload);
    if (!parsed || parsed.success) return { ok: true };
    return {
      ok: false,
      errors: parsed.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((key) => (typeof key === 'symbol' ? String(key) : key)),
        message,
      })),
    };
  }
}
