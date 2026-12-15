import { describe, expect, it } from '@jest/globals';
import { ValidationPipe } from '@nestjs/common';
import { WebsiteEnquiryDto } from '../dto/website-enquiry.dto';
import { CareerApplicationDto } from '../dto/career-application.dto';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const run = (type: any, value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: type }) as Promise<any>;
const messages = async (type: any, value: unknown): Promise<string[]> => {
  try {
    await run(type, value);
    return [];
  } catch (e: any) {
    return e.getResponse().message;
  }
};

const enquiry = {
  formName: 'enquiry',
  name: 'Asha Rao',
  email: 'asha@acme.com',
  company: 'Acme',
  message: 'We need a platform for our team.',
  captchaToken: 't',
};

describe('enquiry DTO', () => {
  it('accepts a valid body and cleans it', async () => {
    const dto = await run(WebsiteEnquiryDto, { ...enquiry, name: '  Asha​  Rao\n' });
    expect(dto.name).toBe('Asha  Rao');
  });
  it('rejects unexpected fields', async () => {
    expect((await messages(WebsiteEnquiryDto, { ...enquiry, isAdmin: true })).length).toBeGreaterThan(0);
  });
  it('rejects unknown formName and budget', async () => {
    expect((await messages(WebsiteEnquiryDto, { ...enquiry, formName: 'hack' })).length).toBe(1);
    expect((await messages(WebsiteEnquiryDto, { ...enquiry, budget: 'a lot' })).length).toBe(1);
  });
  it('one message per bad field, no personal data in it', async () => {
    const m = await messages(WebsiteEnquiryDto, { ...enquiry, name: '1234', email: 'bob@@x' });
    expect(m.filter((x) => /name/i.test(x))).toHaveLength(1);
    expect(m.filter((x) => /email/i.test(x))).toHaveLength(1);
    expect(m.join()).not.toMatch(/1234|bob/);
  });
  it('rejects names that are not real names, on both forms, without echoing them', async () => {
    for (const name of ['qwrtp', 'xyzxc', 'abcd', 'bcdfg']) {
      const m = await messages(WebsiteEnquiryDto, { ...enquiry, name });
      expect(m).toHaveLength(1);
      expect(m[0]).toMatch(/look real/);
      expect(m.join()).not.toContain(name);
    }
    for (const name of ['Shreya Krishnan', 'Christopher Nolan', 'Dhruv Bhatt']) {
      expect(await messages(WebsiteEnquiryDto, { ...enquiry, name })).toHaveLength(0);
    }
  });
  it('enforces max lengths', async () => {
    expect((await messages(WebsiteEnquiryDto, { ...enquiry, name: 'a'.repeat(81) })).length).toBe(1);
    expect((await messages(WebsiteEnquiryDto, { ...enquiry, company: 'a'.repeat(121) })).length).toBe(1);
    expect((await messages(WebsiteEnquiryDto, { ...enquiry, email: `${'a'.repeat(250)}@b.com` })).length).toBe(1);
  });
  it('company is required on the other forms, optional on the contact page', async () => {
    const { company, ...rest } = enquiry;
    expect(await messages(WebsiteEnquiryDto, { ...rest, formName: 'requirements' })).toHaveLength(1);
    expect(await messages(WebsiteEnquiryDto, rest)).toHaveLength(0);
  });
});

describe('careers DTO', () => {
  it('rejects unexpected fields', async () => {
    const m = await messages(CareerApplicationDto, { bogus: 1 });
    expect(m.join()).toMatch(/bogus/);
  });
});

describe('honeypot field', () => {
  it('contactPreferenceNote is accepted; the old name is not', async () => {
    expect(await messages(WebsiteEnquiryDto, { ...enquiry, contactPreferenceNote: '' })).toHaveLength(0);
    expect((await messages(WebsiteEnquiryDto, { ...enquiry, website: '' })).length).toBeGreaterThan(0);
  });
});

describe('every field the website posts is accepted', () => {
  it('enquiry', async () => {
    const full = {
      ...enquiry, countryCode: '+91', phone: '98765 43210', lookingFor: 'Services', interest: 'service',
      service: 'LMS', product: 'X', industry: 'EdTech', projectType: 'New', location: 'Pune',
      timeline: 'Soon', start: 'Now', currency: 'INR', budget: 'Not sure yet', requirements: 'Need LMS',
      consent: 'on', contactPreferenceNote: '', formStartedAt: String(Date.now()),
    };
    expect(await messages(WebsiteEnquiryDto, full)).toEqual([]);
  });
  it('careers', async () => {
    const full = {
      role: 'Dev', experience: '3', name: 'Asha Rao', email: 'a@acme.com', phone: '9876543210',
      location: 'Pune', notice: '30', countryCode: '+91', currentCtc: '6', expectedCtc: '9',
      profile: 'https://linkedin.com/in/a', consent: 'on', captchaToken: 't', source: 'site',
      contactPreferenceNote: '', formStartedAt: String(Date.now()),
    };
    expect(await messages(CareerApplicationDto, full)).toEqual([]);
  });
});
