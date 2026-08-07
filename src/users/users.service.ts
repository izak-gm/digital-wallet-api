import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { randomInt } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { Role } from "../common/enums/role.enum";
import { EmailService } from "@/email/email.service";

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { wallet: true },
    });
    if (!user) throw new NotFoundException("User not found");
    const { password, ...safe } = user;
    return safe;
  }

  async findAll() {
    const users = await this.prisma.user.findMany({
      include: { wallet: true },
      orderBy: { createdAt: "desc" },
    });
    return users.map(({ password, ...safe }) => safe);
  }

  async updateRole(id: string, role: Role) {
    await this.findById(id);
    const updated = await this.prisma.user.update({
      where: { id },
      data: { role },
    });
    const { password, ...safe } = updated;
    return safe;
  }

  async deactivate(id: string) {
    await this.findById(id);
    const updated = await this.prisma.user.update({
      where: { id },
      data: { isActive: false },
    });
    const { password, ...safe } = updated;
    return safe;
  }

  /**
   * Issues a 6-digit code valid for 15 minutes. In production this would be
   * emailed via a mail provider (SES/SendGrid/etc); logged here so the flow
   * is testable without one wired up yet.
   */
  async requestEmailVerification(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("User not found");
    if (user.emailVerified) {
      throw new BadRequestException("Email is already verified");
    }

    const code = String(randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await this.prisma.emailVerificationCode.create({
      data: { userId, code, expiresAt },
    });

    await this.emailService.sendEmail(
      user.email,
      "Verify Your Email",
      `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
        <h2>Email Verification</h2>

        <p>Hello <strong>${user.firstName}</strong>,</p>

        <p>Your verification code is:</p>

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
          If you didn't request this code, someone requested for email verification.
          Please secure you account or otherwise report.
        </p>
      </div>
    `,
    );

    return {
      message: "Verification code sent to your email",
    };
  }

  async verifyEmail(userId: string, code: string) {
    const record = await this.prisma.emailVerificationCode.findFirst({
      where: { userId, code, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!record) {
      throw new BadRequestException("Invalid or expired verification code");
    }

    await this.prisma.$transaction([
      this.prisma.emailVerificationCode.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { emailVerified: true },
      }),
    ]);

    return { message: "Email verified successfully" };
  }
}
