import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  register(@Body() body: any) {
    return this.authService.register({
      username: body?.username,
      password: body?.password,
      name: body?.name,
      email: body?.email,
    });
  }

  @Post('login')
  login(@Body() body: any) {
    return this.authService.login({
      identifier: body?.identifier ?? body?.username ?? body?.email,
      password: body?.password,
    });
  }

  @UseGuards(AuthGuard)
  @Get('me')
  me(@Request() req) {
    return this.authService.sanitizeUser(req.user);
  }
}
