import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Role } from '../common/enums/role.enum';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { wallet: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const { password, ...safe } = user;
    return safe;
  }

  async findAll() {
    const users = await this.prisma.user.findMany({
      include: { wallet: true },
      orderBy: { createdAt: 'desc' },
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
}
