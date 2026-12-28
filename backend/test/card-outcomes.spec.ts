import { randomUUID } from 'node:crypto';
import { UnprocessableEntityException } from '@nestjs/common';
import { CardService } from '../src/cards';
import { ActionService } from '../src/actions';
import { Database } from '../src/database';

describe('explicit application outcomes', () => {
  const transaction = jest.fn().mockResolvedValue(undefined);
  const db = { transaction } as unknown as Database;
  const actions = new ActionService(db);
  const cards = new CardService(db, actions);
  beforeEach(() => transaction.mockClear());
  it.each(['hired','rejected','withdrawn','position_closed'])('accepts %s and treats it as terminal', async status => {
    await cards.create(randomUUID(), { title:'结果记录', role:'工程师', status }, randomUUID());
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(actions.isTerminal(status)).toBe(true);
  });
  it('rejects new legacy closed values but treats historical closed as terminal', async () => {
    await expect(cards.create(randomUUID(), { title:'记录', role:'工程师', status:'closed' }, randomUUID())).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(cards.patch(randomUUID(), randomUUID(), { status:'closed' }, randomUUID(), '"1"')).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(transaction).not.toHaveBeenCalled();
    expect(actions.isTerminal('closed')).toBe(true);
    expect(actions.isTerminal('offer')).toBe(false);
  });
});
