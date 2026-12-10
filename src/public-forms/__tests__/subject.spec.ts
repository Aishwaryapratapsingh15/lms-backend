import { describe, expect, it } from '@jest/globals';
import * as nodemailer from 'nodemailer';
import { buildEnquirySubject } from '../protection/subject.util';

describe('enquiry subject', () => {
  it('"<Service/Product>, <Budget> | <Company>"', () => {
    expect(
      buildEnquirySubject({ service: 'LMS', budget: '₹5L – ₹10L', company: 'Acme', formName: 'Contact page' }),
    ).toBe('LMS, ₹5L – ₹10L | Acme');
  });
  it('falls back to the form name', () => {
    expect(buildEnquirySubject({ company: 'Acme', formName: 'Contact page' })).toBe('Contact page | Acme');
  });
  it('strips line breaks and control characters', () => {
    const s = buildEnquirySubject({
      service: 'LMS\r\nBcc: evil@x.com',
      company: 'A\u0000cme\n',
      formName: 'f',
    });
    expect(s).not.toMatch(/[\r\n\u0000]/);
  });
  it('is capped at about 150 characters', () => {
    expect(buildEnquirySubject({ service: 'x'.repeat(500), formName: 'f' }).length).toBeLessThanOrEqual(152);
  });
  it('header injection cannot add a header in the built message', async () => {
    const subject = buildEnquirySubject({
      service: 'Hi\r\nBcc: evil@x.com',
      company: 'Acme',
      formName: 'f',
    });
    const t = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const info: any = await t.sendMail({ from: 'a@a.com', to: 'b@b.com', subject, text: 'x' });
    const headers = info.message.toString().split(/\r\n\r\n/)[0];
    expect(headers).not.toMatch(/^Bcc:/im);
  });
});
