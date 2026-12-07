import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

export interface ProjectInviteEmailParams {
  to: string;
  projectTitle: string;
  projectId: string;
  inviterName: string;
  isNewUser: boolean;
}

export interface SendMailResult {
  sent: boolean;
  reason?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly configService: ConfigService) {}

  private getConfig() {
    const user = (this.configService.get<string>('MAIL_USER') || '').trim();
    // Gmail App Passwords are often copied with spaces ("abcd efgh ijkl mnop")
    const pass = (this.configService.get<string>('MAIL_PASS') || '').replace(/\s+/g, '');
    const from = (this.configService.get<string>('MAIL_FROM') || '').trim() || `Nekot PM <${user}>`;
    const frontendUrl = (
      this.configService.get<string>('FRONTEND_URL') || 'http://localhost:5173'
    ).replace(/\/+$/, '');

    return { user, pass, from, frontendUrl };
  }

  isConfigured(): boolean {
    const { user, pass } = this.getConfig();
    return Boolean(user && pass);
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async sendProjectInvite(params: ProjectInviteEmailParams): Promise<SendMailResult> {
    const { user, pass, from, frontendUrl } = this.getConfig();
    if (!user || !pass) {
      this.logger.warn(
        `Correo no enviado a ${params.to}: faltan MAIL_USER y MAIL_PASS en el archivo .env`,
      );
      return {
        sent: false,
        reason: 'Configura MAIL_USER y MAIL_PASS en el backend para enviar correos',
      };
    }

    const projectUrl = `${frontendUrl}/project/${params.projectId}`;
    const actionUrl = params.isNewUser ? `${frontendUrl}/login` : projectUrl;
    const safeInviter = this.escapeHtml(params.inviterName);
    const safeTitle = this.escapeHtml(params.projectTitle);

    const subject = `Te invitaron al proyecto "${params.projectTitle}" en Nekot PM`;
    const text = params.isNewUser
      ? `${params.inviterName} te invitó al proyecto "${params.projectTitle}" en Nekot PM.\n\nIngresa a ${actionUrl} e inicia sesión con Google (${params.to}) o crea una cuenta con ese mismo correo para ver el tablero.\n`
      : `${params.inviterName} te agregó al proyecto "${params.projectTitle}" en Nekot PM.\n\nAbre el tablero aquí: ${actionUrl}\n`;

    const html = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; background:#f4f5f7; padding:32px 16px; color:#172b4d;">
        <div style="max-width:520px; margin:0 auto; background:#ffffff; border-radius:14px; overflow:hidden; box-shadow:0 6px 24px rgba(9,30,66,0.08);">
          <div style="background:linear-gradient(135deg,#6851FB,#3D2D99); padding:24px 28px; color:#ffffff;">
            <h1 style="margin:0; font-size:20px; font-weight:700;">Nekot PM</h1>
            <p style="margin:6px 0 0; font-size:13px; opacity:0.85;">Invitación a proyecto</p>
          </div>
          <div style="padding:28px;">
            <p style="margin:0 0 14px; font-size:15px; line-height:1.6;">
              Hola, <strong>${safeInviter}</strong> te invitó a colaborar en el proyecto:
            </p>
            <div style="background:#efedff; border-left:4px solid #6851FB; padding:12px 16px; border-radius:8px; margin:0 0 20px;">
              <strong style="font-size:16px; color:#281d6b;">${safeTitle}</strong>
            </div>
            <p style="margin:0 0 22px; font-size:14px; color:#42526e; line-height:1.6;">
              ${
                params.isNewUser
                  ? `Entra a Nekot PM e inicia sesión con Google (<strong>${this.escapeHtml(params.to)}</strong>) o crea tu cuenta usando ese mismo correo para acceder al tablero automáticamente.`
                  : 'Ya tienes acceso al tablero Kanban para ver y actualizar el avance de las tareas.'
              }
            </p>
            <a href="${actionUrl}" style="display:inline-block; background:#6851FB; color:#ffffff; text-decoration:none; font-weight:600; font-size:14px; padding:12px 22px; border-radius:10px;">
              ${params.isNewUser ? 'Entrar a Nekot PM' : 'Abrir proyecto'}
            </a>
          </div>
        </div>
      </div>
    `;

    try {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user, pass },
      });

      await transporter.sendMail({
        from,
        to: params.to,
        subject,
        text,
        html,
      });

      this.logger.log(`Invitación enviada por Gmail a ${params.to} (proyecto ${params.projectId})`);
      return { sent: true };
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Error enviando correo a ${params.to}: ${errMsg}`);
      return {
        sent: false,
        reason: 'No se pudo enviar el correo (verifica MAIL_USER y contraseña de aplicación en Gmail)',
      };
    }
  }
}
