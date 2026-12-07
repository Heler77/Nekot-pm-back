import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { MailService } from './mail.service';

describe('MailService', () => {
  it('returns sent: false without throwing when SMTP credentials are missing', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn(() => ''),
          },
        },
      ],
    }).compile();

    const service = module.get<MailService>(MailService);
    expect(service.isConfigured()).toBe(false);

    const res = await service.sendProjectInvite({
      to: 'compa@gmail.com',
      projectTitle: 'Nekot <PM>',
      projectId: 'proj1',
      inviterName: 'Luciana',
      isNewUser: true,
    });

    expect(res.sent).toBe(false);
    expect(res.reason).toContain('MAIL_USER');
  });

  it('reports configured when MAIL_USER and MAIL_PASS are provided', async () => {
    const values: Record<string, string> = {
      MAIL_USER: 'luciredi7@gmail.com',
      MAIL_PASS: 'abcd efgh ijkl mnop',
      FRONTEND_URL: 'http://localhost:5173',
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => values[key] || ''),
          },
        },
      ],
    }).compile();

    const service = module.get<MailService>(MailService);
    expect(service.isConfigured()).toBe(true);
  });
});
