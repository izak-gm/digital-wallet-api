import { Controller, Get, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { ReportsService } from "./reports.service";
import { Roles } from "../common/decorators/roles.decorator";
import { Role } from "../common/enums/role.enum";
import { VolumeQueryDto } from "./dto/volume-query.dto";

@ApiTags("Admin Reports")
@ApiBearerAuth("access-token")
@Roles(Role.ADMIN)
@Controller({ path: "admin/reports", version: "1" })
export class AdminReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @ApiOperation({
    summary:
      "[ADMIN] Platform-wide overview: users, wallets, transaction totals",
  })
  @Get("overview")
  getOverview() {
    return this.reportsService.getPlatformOverview();
  }

  @ApiOperation({ summary: "[ADMIN] Download the platform overview as CSV" })
  @Get("overview/csv")
  async getOverviewCsv(@Res() res: Response) {
    const csv = await this.reportsService.getPlatformOverviewCsv();
    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="platform-overview.csv"',
    );
    res.send(csv);
  }

  @ApiOperation({
    summary:
      "[ADMIN] M-Pesa reconciliation: success/failed/pending by channel, and stuck transactions",
  })
  @Get("mpesa-reconciliation")
  getMpesaReconciliation() {
    return this.reportsService.getMpesaReconciliation();
  }

  @ApiOperation({
    summary: "[ADMIN] Transaction volume over time (daily or weekly buckets)",
  })
  @Get("volume")
  getVolume(@Query() query: VolumeQueryDto) {
    return this.reportsService.getVolumeReport(query.period);
  }

  @ApiOperation({
    summary:
      "[ADMIN] User growth: registrations over time, active vs deactivated",
  })
  @Get("user-growth")
  getUserGrowth() {
    return this.reportsService.getUserGrowth();
  }
}
