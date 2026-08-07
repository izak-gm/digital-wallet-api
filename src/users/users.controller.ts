import { Body, Controller, Get, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { UsersService } from "./users.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { Roles } from "../common/decorators/roles.decorator";
import { Role } from "../common/enums/role.enum";
import { UpdateRoleDto } from "./dto/update-role.dto";
import { VerifyEmailDto } from "./dto/verify-email.dto";

@ApiTags("Users")
@ApiBearerAuth("access-token")
@Controller({ path: "users", version: "1" })
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @ApiOperation({
    summary: "Get the current authenticated user profile + wallet",
  })
  @Get("me")
  getProfile(@CurrentUser("userId") userId: string) {
    return this.usersService.findById(userId);
  }

  @ApiOperation({
    summary: "Send a 6-digit email verification code to the current user",
  })
  @Post("me/verify-email/request")
  requestEmailVerification(@CurrentUser("userId") userId: string) {
    return this.usersService.requestEmailVerification(userId);
  }

  @ApiOperation({
    summary: "Confirm the current user's email with the code sent to it",
  })
  @Post("me/verify-email/confirm")
  confirmEmailVerification(
    @CurrentUser("userId") userId: string,
    @Body() dto: VerifyEmailDto,
  ) {
    return this.usersService.verifyEmail(userId, dto.code);
  }

  @ApiOperation({ summary: "[ADMIN] List all users" })
  @Roles(Role.ADMIN)
  @Get()
  findAll() {
    return this.usersService.findAll();
  }

  @ApiOperation({ summary: "[ADMIN] Get a single user by id" })
  @Roles(Role.ADMIN)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.usersService.findById(id);
  }

  @ApiOperation({ summary: "[ADMIN] Change a user's role" })
  @Roles(Role.ADMIN)
  @Patch(":id/role")
  updateRole(@Param("id") id: string, @Body() dto: UpdateRoleDto) {
    return this.usersService.updateRole(id, dto.role);
  }

  @ApiOperation({ summary: "[ADMIN] Deactivate a user" })
  @Roles(Role.ADMIN)
  @Patch(":id/deactivate")
  deactivate(@Param("id") id: string) {
    return this.usersService.deactivate(id);
  }
}
