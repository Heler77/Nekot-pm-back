import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { FirebaseService } from './firebase.service';
import { AuthService } from './auth.service';
import { User, UserDocument } from '../schemas/user.schema';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private firebaseService: FirebaseService,
    private authService: AuthService,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
  ) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('No token provided');
    }

    const token = authHeader.split('Bearer ')[1];

    // 1. Check local JWT (username/password accounts)
    const localPayload = this.authService.verifyLocalToken(token);
    if (localPayload) {
      const localUser = await this.authService.findUserById(localPayload.sub);
      if (!localUser) {
        throw new UnauthorizedException('Invalid token');
      }
      request.user = localUser;
      return true;
    }

    // 2. Fallback to Firebase ID Token (Google login)
    try {
      const decodedToken = await this.firebaseService.getAuth().verifyIdToken(token);
      const email = decodedToken.email?.toLowerCase();

      let user = await this.userModel.findOne({ firebaseUid: decodedToken.uid });
      if (!user && email) {
        user = await this.userModel.findOne({ email });
        if (user) {
          user.firebaseUid = decodedToken.uid;
          if (!user.avatar && decodedToken.picture) {
            user.avatar = decodedToken.picture;
          }
          await user.save();
        }
      }

      if (!user) {
        const createData: Partial<User> = {
          firebaseUid: decodedToken.uid,
          name: decodedToken.name || email?.split('@')[0] || 'Usuario',
          avatar: decodedToken.picture || '',
        };
        if (email) {
          createData.email = email;
        }
        user = await this.userModel.create(createData);
      }

      await this.authService.claimPendingInvites(user._id.toString(), user.email);
      request.user = user;
      return true;
    } catch (error) {
      console.error(error);
      throw new UnauthorizedException('Invalid token');
    }
  }
}
