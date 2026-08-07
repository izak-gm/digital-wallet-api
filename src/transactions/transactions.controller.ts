import { Controller, Get, Param, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { TransactionsService } from "./transactions.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { QueryTransactionsDto } from "./dto/query-transactions.dto";

@ApiTags("Transactions")
@ApiBearerAuth("access-token")
@Controller({ path: "transactions", version: "1" })
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @ApiOperation({
    summary: "Get paginated transaction history for the current user",
  })
  @Get()
  getHistory(
    @CurrentUser("userId") userId: string,
    @Query() query: QueryTransactionsDto,
  ) {
    return this.transactionsService.getHistory(userId, query);
  }

  @ApiOperation({ summary: "Get a single transaction by id" })
  @Get(":id")
  getOne(@CurrentUser("userId") userId: string, @Param("id") id: string) {
    return this.transactionsService.getById(userId, id);
  }
}
