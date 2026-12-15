export interface Cache<T> {
  hasItem(key: string): boolean;
  getItem(key: string): T | null;
  setItem(key: string, value: T): void;
}

export interface CacheAsync<T> {
  hasItem(key: string): Promise<boolean>;
  getItem(key: string): Promise<T | null>;
  setItem(key: string, value: T): Promise<void>;
}

export class MemoryCache<T> implements Cache<T> {
  private map: Map<string, T>;

  constructor() {
    this.map = new Map();
  }

  hasItem(key: string): boolean {
    return this.map.has(key);
  }

  getItem(key: string): T | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: T): void {
    this.map.set(key, value);
  }
}
