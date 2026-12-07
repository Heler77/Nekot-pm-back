import { Module, Global } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FirebaseService } from './firebase.service';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { ProjectAccessGuard } from './project-access.guard';
import { User, UserSchema } from '../schemas/user.schema';
import { Project, ProjectSchema } from '../schemas/project.schema';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Project.name, schema: ProjectSchema },
    ]),
  ],
  controllers: [AuthController],
  providers: [FirebaseService, AuthService, AuthGuard, ProjectAccessGuard],
  exports: [FirebaseService, AuthService, AuthGuard, ProjectAccessGuard],
})
export class AuthModule {}
