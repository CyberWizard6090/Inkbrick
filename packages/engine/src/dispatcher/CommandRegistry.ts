import type { AnyCommand } from '../commands/Command';

/** Зарегистрированные команды по имени. */
export class CommandRegistry {
  private readonly commands = new Map<string, AnyCommand>();

  register(command: AnyCommand): void {
    this.commands.set(command.type, command);
  }

  unregister(type: string): void {
    this.commands.delete(type);
  }

  /** Returns a snapshot of registered command names in registration order. */
  list(): readonly string[] {
    return [...this.commands.keys()];
  }

  has(type: string): boolean {
    return this.commands.has(type);
  }

  get(type: string): AnyCommand | undefined {
    return this.commands.get(type);
  }
}
