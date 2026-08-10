import { Controller, Get, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { ReportsService } from "./reports.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { StatementQueryDto } from "./dto/statement-query.dto";

@ApiTags("Reports")
@ApiBearerAuth("access-token")
@Controller({ path: "reports", version: "1" })
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @ApiOperation({ summary: "Get a paginated, filterable statement for the current user (JSON)" })
  @Get("statement")
  getStatement(@CurrentUser("userId") userId: string, @Query() query: StatementQueryDto) {
    return this.reportsService.getUserStatement(
      userId,
      query.from,
      query.to,
      query.type,
      query.page,
      query.limit,
    );
  }

  @ApiOperation({
    summary: "Download the current user's statement as CSV",
    description: "Exports every transaction matching the current from/to/type filter — not just the current table page.",
  })
  @Get("statement/csv")
  async getStatementCsv(
    @CurrentUser("userId") userId: string,
    @Query() query: StatementQueryDto,
    @Res() res: Response,
  ) {
    const csv = await this.reportsService.getUserStatementCsv(userId, query.from, query.to, query.type);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", 'attachment; filename="statement.csv"');
    res.send(csv);
  }

  @ApiOperation({
    summary: "Download the current user's statement as PDF",
    description: "Exports every transaction matching the current from/to/type filter — not just the current table page.",
  })
  @Get("statement/pdf")
  async getStatementPdf(
    @CurrentUser("userId") userId: string,
    @Query() query: StatementQueryDto,
    @Res() res: Response,
  ) {
    const pdf = await this.reportsService.getUserStatementPdf(userId, query.from, query.to, query.type);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="statement.pdf"');
    res.send(pdf);
  }
}
