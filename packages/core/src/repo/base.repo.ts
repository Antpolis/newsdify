export abstract class BaseRepository<TEntity = unknown, TId = string> {
  create(_input: Partial<TEntity>): Promise<TEntity> {
    throw new Error("Method 'create' not implemented.");
  }

  getById(_id: TId): Promise<TEntity | null> {
    throw new Error("Method 'getById' not implemented.");
  }

  updateById(_id: TId, _input: Partial<TEntity>): Promise<TEntity | null> {
    throw new Error("Method 'updateById' not implemented.");
  }

  deleteById(_id: TId): Promise<boolean> {
    throw new Error("Method 'deleteById' not implemented.");
  }
}
