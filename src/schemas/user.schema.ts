import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type UserDocument = User & Document;

@Schema({ timestamps: true })
export class User {
  @Prop({ unique: true, sparse: true })
  email?: string;

  @Prop({ unique: true, sparse: true })
  username?: string;

  @Prop({ select: false })
  passwordHash?: string;

  @Prop()
  name: string;

  @Prop()
  avatar: string;

  @Prop({ unique: true, sparse: true })
  firebaseUid?: string;
}

export const UserSchema = SchemaFactory.createForClass(User);
