import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcryptjs";
import { randomInt } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { RegisterDto } from "./dto/register.dto";
import { LoginDto } from "./dto/login.dto";
import { JwtPayload } from "./interfaces/jwt-payload.interface";
import { Role } from "../common/enums/role.enum";
import { EmailService } from "@/email/email.service";

const SALT_ROUNDS = 12;

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private emailService: EmailService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new ConflictException("Email is already registered");
    }

    const hashedPassword = await bcrypt.hash(dto.password, SALT_ROUNDS);

    // Create user + wallet atomically: wallet is created automatically on register
    const user = await this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          email: dto.email,
          password: hashedPassword,
          firstName: dto.firstName,
          lastName: dto.lastName,
          role: Role.USER,
        },
      });

      await tx.wallet.create({
        data: {
          userId: createdUser.id,
          balance: 0,
          currency: "KES",
        },
      });

      return createdUser;
    });

    const tokens = await this.issueTokens({
      sub: user.id,
      email: user.email,
      role: user.role as Role,
    });

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException("Invalid credentials");
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.password);
    if (!passwordMatches) {
      throw new UnauthorizedException("Invalid credentials");
    }

    const tokens = await this.issueTokens({
      sub: user.id,
      email: user.email,
      role: user.role as Role,
    });

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  async refreshTokens(rawRefreshToken: string) {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(rawRefreshToken, {
        secret: process.env.JWT_REFRESH_SECRET,
      });
    } catch (err: any) {
      if (err?.name === "TokenExpiredError") {
        throw new UnauthorizedException(
          "Refresh token expired, please log in again",
        );
      }
      throw new UnauthorizedException("Invalid refresh token");
    }

    const storedTokens = await this.prisma.refreshToken.findMany({
      where: {
        userId: payload.sub,
        revoked: false,
        expiresAt: { gt: new Date() },
      },
    });

    let matchedTokenId: string | null = null;
    for (const stored of storedTokens) {
      const matches = await bcrypt.compare(rawRefreshToken, stored.hashedToken);
      if (matches) {
        matchedTokenId = stored.id;
        break;
      }
    }

    if (!matchedTokenId) {
      throw new UnauthorizedException(
        "Refresh token not recognized (may be reused/revoked)",
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException("User no longer exists or is inactive");
    }

    // Rotate: revoke used token, issue new pair
    await this.prisma.refreshToken.update({
      where: { id: matchedTokenId },
      data: { revoked: true },
    });

    const tokens = await this.issueTokens({
      sub: user.id,
      email: user.email,
      role: user.role as Role,
    });

    return tokens;
  }

  async logout(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revoked: false },
      data: { revoked: true },
    });
    return { message: "Logged out successfully" };
  }

  /**
   * Always returns the same generic message whether or not the email
   * exists — revealing which emails are registered is an account
   * enumeration vulnerability. The code is only actually created/sent
   * if a matching, active user is found.
   */
  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const genericResponse = {
      message: "If that email is registered, a reset code has been sent.",
    };

    if (!user || !user.isActive) {
      return genericResponse;
    }

    const code = String(randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await this.prisma.passwordResetCode.create({
      data: { userId: user.id, code, expiresAt },
    });
    await this.emailService.sendEmail(
      user.email,
      "Reset Passowrd",
      `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
        <h2>Password Reset</h2>

        <p>Hello <strong>${user.firstName}</strong>,</p>

        <p>Your Rest Password code is:</p>

        <h1
          style="
            text-align:center;
            letter-spacing:10px;
            color:#2563eb;
          "
        >
          ${code}
        </h1>

        <p>This code expires in <strong>15 minutes</strong>.</p>

        <p>
          If you didn't request this code, someone requested for email reset.
          Please secure you account or otherwise report.
        </p>
      </div>
    `,
    );

    return genericResponse;
  }

  async resetPassword(email: string, code: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Same generic failure whether the email or the code is wrong —
      // don't give an attacker a way to distinguish the two cases.
      throw new BadRequestException("Invalid or expired reset code");
    }

    const record = await this.prisma.passwordResetCode.findFirst({
      where: {
        userId: user.id,
        code,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!record) {
      throw new BadRequestException("Invalid or expired reset code");
    }

    const hashedPassword = await bcrypt.hash(newPassword, SALT_ROUNDS);

    await this.prisma.$transaction([
      this.prisma.passwordResetCode.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { password: hashedPassword },
      }),
      // Force re-login everywhere — a password reset should invalidate any
      // session that might have been established before the compromise/reset.
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revoked: false },
        data: { revoked: true },
      }),
    ]);

    return {
      message:
        "Password reset successfully. Please log in with your new password.",
    };
  }

  private async issueTokens(payload: JwtPayload) {
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: process.env.JWT_ACCESS_SECRET,
      expiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? "15m",
    });

    const refreshToken = await this.jwtService.signAsync(payload, {
      secret: process.env.JWT_REFRESH_SECRET,
      expiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? "7d",
    });

    const hashedToken = await bcrypt.hash(refreshToken, SALT_ROUNDS);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7); // matches default 7d expiry

    await this.prisma.refreshToken.create({
      data: {
        userId: payload.sub,
        hashedToken,
        expiresAt,
      },
    });

    return { accessToken, refreshToken };
  }

  private sanitizeUser(user: any) {
    const { password, ...safe } = user;
    return safe;
  }
}
