import { randomUUID } from 'node:crypto';
import { UnprocessableEntityException } from '@nestjs/common';
import { CardService } from '../src/cards';
import { Database } from '../src/database';
import { ActionService } from '../src/actions';

describe('application card field validation', () => {
  const transaction = jest.fn().mockResolvedValue(undefined);
  const service = new CardService({ transaction } as unknown as Database, {} as ActionService);
  beforeEach(() => transaction.mockClear());

  it.each([undefined, null, '', '  ', 12, '岗'.repeat(121)])('rejects missing/invalid role %p before writing', async role => {
    const body = { title: '投递记录', ...(role === undefined ? {} : { role }) };
    await expect(service.create(randomUUID(), body, randomUUID())).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([undefined, null, '', '  ', ' boss直聘 '])('allows optional platform %p', async source => {
    await service.create(randomUUID(), { title: '投递记录', role: '产品经理', ...(source === undefined ? {} : { source }) }, randomUUID());
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it.each([123, {}, '台'.repeat(81)])('rejects invalid platform %p', async source => {
    await expect(service.create(randomUUID(), { title: '投递记录', role: '产品经理', source }, randomUUID())).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('partial edits may omit role but cannot clear it', async () => {
    await service.patch(randomUUID(), randomUUID(), { note: '补记' }, randomUUID(), '"1"');
    expect(transaction).toHaveBeenCalledTimes(1);
    for (const role of [null, '', '  ']) {
      await expect(service.patch(randomUUID(), randomUUID(), { role }, randomUUID(), '"1"')).rejects.toBeInstanceOf(UnprocessableEntityException);
    }
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
