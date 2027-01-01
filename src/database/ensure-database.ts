import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';

const connections = new WeakMap<DataSource, Promise<void>>();

export async function ensureDatabase(dataSource: DataSource): Promise<void> {
  if (dataSource.isInitialized) return;
  let pending = connections.get(dataSource);
  if (!pending) {
    pending = dataSource
      .initialize()
      .then(() => undefined)
      .catch(() => {
        throw new ServiceUnavailableException('Database is unavailable');
      })
      .finally(() => connections.delete(dataSource));
    connections.set(dataSource, pending);
  }
  await pending;
}
