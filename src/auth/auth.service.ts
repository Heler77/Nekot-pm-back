import {
  BadRequestException,
  ConflictException,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Model } from 'mongoose';
import { User, UserDocument } from '../schemas/user.schema';
import { Project, ProjectDocument } from '../schemas/project.schema';

interface LocalJwtPayload {
  sub: string;
  type: 'local';
  iat: number;
  exp: number;
}

export interface RegisterDto {
  username?: string;
  password?: string;
  name?: string;
  email?: string;
}

export interface LoginDto {
  identifier?: string;
  password?: string;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly tokenTtlSeconds = 60 * 60 * 24 * 7; // 7 days

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Project.name) private readonly projectModel: Model<ProjectDocument>,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit() {
    // Ensure legacy non-sparse unique indexes on email/firebaseUid do not block local users
    try {
      const indexes = await this.userModel.collection.indexes();
      let droppedLegacy = false;
      for (const idx of indexes) {
        if ((idx.name === 'email_1' || idx.name === 'firebaseUid_1') && idx.unique && !idx.sparse) {
          await this.userModel.collection.dropIndex(idx.name);
          droppedLegacy = true;
        }
      }
      if (droppedLegacy) {
        await this.userModel.syncIndexes();
      }
    } catch {
      // Ignore if collection does not exist yet or test environment has no live DB
    }
  }

  private getJwtSecret(): string {
    return (
      this.configService.get<string>('JWT_SECRET') ||
      'nekot-pm-dev-jwt-secret-change-in-production'
    );
  }

  private hashPassword(password: string): string {
    const salt = randomBytes(16).toString('hex');
    const derived = scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  private verifyPassword(password: string, storedHash: string): boolean {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return false;
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return timingSafeEqual(keyBuf, derivedBuf);
  }

  private toBase64Url(input: Buffer | string): string {
    return Buffer.from(input)
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  }

  private fromBase64Url(input: string): string {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
  }

  signLocalToken(userId: string): string {
    const now = Math.floor(Date.now() / 1000);
    const header = this.toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload: LocalJwtPayload = {
      sub: userId,
      type: 'local',
      iat: now,
      exp: now + this.tokenTtlSeconds,
    };
    const encodedPayload = this.toBase64Url(JSON.stringify(payload));
    const signingInput = `${header}.${encodedPayload}`;
    const signature = this.toBase64Url(
      createHmac('sha256', this.getJwtSecret()).update(signingInput).digest(),
    );
    return `${signingInput}.${signature}`;
  }

  verifyLocalToken(token: string): LocalJwtPayload | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, encodedSig] = parts;
    try {
      const header = JSON.parse(this.fromBase64Url(encodedHeader));
      if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;

      const signingInput = `${encodedHeader}.${encodedPayload}`;
      const expectedSig = this.toBase64Url(
        createHmac('sha256', this.getJwtSecret()).update(signingInput).digest(),
      );

      const sigBuf = Buffer.from(encodedSig);
      const expectedBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
        return null;
      }

      const payload = JSON.parse(this.fromBase64Url(encodedPayload)) as LocalJwtPayload;
      if (payload.type !== 'local' || !payload.sub) return null;
      if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  sanitizeUser(user: UserDocument) {
    return {
      _id: user._id.toString(),
      username: user.username,
      email: user.email,
      name: user.name,
      avatar: user.avatar || '',
    };
  }

  async findUserById(id: string): Promise<UserDocument | null> {
    return this.userModel.findById(id);
  }

  async claimPendingInvites(userId: string, email?: string): Promise<void> {
    const normalizedEmail = (email || '').trim().toLowerCase();
    if (!normalizedEmail) return;
    await this.projectModel.updateMany(
      { pendingInvites: normalizedEmail },
      {
        $addToSet: { members: userId },
        $pull: { pendingInvites: normalizedEmail },
      },
    );
  }

  async register(dto: RegisterDto) {
    const rawUsername = (dto.username || '').trim();
    const username = rawUsername.toLowerCase();
    const password = dto.password || '';
    const rawEmail = (dto.email || '').trim().toLowerCase();
    const name = (dto.name || '').trim() || rawUsername;

    if (!/^[a-z0-9_.-]{3,30}$/.test(username)) {
      throw new BadRequestException(
        'El usuario debe tener entre 3 y 30 caracteres (letras, números, ".", "_" o "-")',
      );
    }

    if (password.length < 6) {
      throw new BadRequestException('La contraseña debe tener al menos 6 caracteres');
    }

    if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      throw new BadRequestException('El formato del correo electrónico no es válido');
    }

    const existingUsername = await this.userModel.findOne({ username });
    if (existingUsername) {
      throw new ConflictException('El nombre de usuario ya está en uso');
    }

    if (rawEmail) {
      const existingEmail = await this.userModel.findOne({ email: rawEmail });
      if (existingEmail) {
        throw new ConflictException('El correo electrónico ya está registrado');
      }
    }

    const userData: Partial<User> = {
      username,
      passwordHash: this.hashPassword(password),
      name,
      avatar: '',
    };
    if (rawEmail) {
      userData.email = rawEmail;
    }

    const user = await this.userModel.create(userData);
    await this.claimPendingInvites(user._id.toString(), user.email);
    const token = this.signLocalToken(user._id.toString());
    return {
      token,
      user: this.sanitizeUser(user),
    };
  }

  async login(dto: LoginDto) {
    const identifier = (dto.identifier || '').trim().toLowerCase();
    const password = dto.password || '';

    if (!identifier || !password) {
      throw new BadRequestException('Debes ingresar usuario o correo y contraseña');
    }

    const user = await this.userModel
      .findOne({
        $or: [{ username: identifier }, { email: identifier }],
      })
      .select('+passwordHash');

    if (!user) {
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }

    if (!user.passwordHash) {
      throw new UnauthorizedException(
        'Esta cuenta usa inicio de sesión con Google. Pulsa "Continuar con Google".',
      );
    }

    if (!this.verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }

    await this.claimPendingInvites(user._id.toString(), user.email);
    const token = this.signLocalToken(user._id.toString());
    return {
      token,
      user: this.sanitizeUser(user),
    };
  }
}
