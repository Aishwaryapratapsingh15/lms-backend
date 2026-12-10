import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PublicFormsService } from '../public-forms.service';

const held = {
  id: '11111111-1111-1111-1111-111111111111',
  formName: 'enquiry',
  name: 'Asha Rao',
  email: 'asha@acme.com',
  phone: null,
  company: 'asdfghj',
  service: 'LMS',
  product: null,
  budget: 'Not sure yet',
  message: 'Need a platform',
  needsReview: true,
};

function make(row: unknown, updated = 1) {
  const tx = { websiteEnquiry: { updateMany: jest.fn<(...a: any[]) => Promise<any>>().mockResolvedValue({ count: updated }) } };
  const prisma = {
    websiteEnquiry: { findUnique: jest.fn<(...a: any[]) => Promise<any>>().mockResolvedValue(row) },
    $transaction: jest.fn<(cb: (t: unknown) => unknown) => unknown>((cb) => cb(tx)),
  };
  const teams = { notifyNewLead: jest.fn<(...a: any[]) => Promise<any>>().mockResolvedValue(undefined) };
  const email = { sendLeadAcknowledgementEmail: jest.fn<(...a: any[]) => Promise<any>>().mockResolvedValue(undefined) };
  const config = { get: () => undefined };
  const svc: any = new PublicFormsService(prisma as never, config as never, teams as never, email as never, { cfg: { reviewTo: [] } } as never);
  svc.attachOrCreateLead = jest.fn<(...a: any[]) => Promise<any>>().mockResolvedValue({ id: 'lead-1', fullName: 'Asha Rao', company: 'asdfghj', email: 'asha@acme.com', phone: null, source: 'website' });
  svc.sendMail = jest.fn<(...a: any[]) => Promise<any>>().mockResolvedValue(undefined);
  return { svc, tx, teams, email };
}

describe('releaseEnquiry', () => {
  let t: ReturnType<typeof make>;
  beforeEach(() => { t = make({ ...held }); });

  it('creates the lead, clears the flag, notifies and mails sales', async () => {
    const res = await t.svc.releaseEnquiry(held.id);
    expect(res).toMatchObject({ enquiryId: held.id, leadId: 'lead-1' });
    expect(t.tx.websiteEnquiry.updateMany).toHaveBeenCalledWith({
      where: { id: held.id, needsReview: true },
      data: { needsReview: false, leadId: 'lead-1' },
    });
    expect(t.teams.notifyNewLead).toHaveBeenCalled();
    const mail = t.svc.sendMail.mock.calls[0][0];
    expect(mail.subject).toBe('LMS, Not sure yet | asdfghj');
    expect(mail.subject).not.toMatch(/REVIEW/);
  });
  it('404 for an unknown id', async () => {
    await expect(make(null).svc.releaseEnquiry(held.id)).rejects.toMatchObject({ status: 404 });
  });
  it('400 when it is not held', async () => {
    await expect(make({ ...held, needsReview: false }).svc.releaseEnquiry(held.id)).rejects.toMatchObject({ status: 400 });
  });
  it('400 and no mail when another admin released it first', async () => {
    const m = make({ ...held }, 0);
    await expect(m.svc.releaseEnquiry(held.id)).rejects.toMatchObject({ status: 400 });
    expect(m.svc.sendMail).not.toHaveBeenCalled();
    expect(m.teams.notifyNewLead).not.toHaveBeenCalled();
  });
});
