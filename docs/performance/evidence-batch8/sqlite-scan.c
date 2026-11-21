/* Compile against expo-sqlite's vendor/sqlite3/sqlite3.c with SQLITE_ENABLE_STMT_SCANSTATUS. */
#include "sqlite3.h"
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static void check(int ok, sqlite3 *db) {
  if (!ok) { fprintf(stderr, "%s\n", exsqlite3_errmsg(db)); exit(1); }
}
static int compare(const void *left, const void *right) {
  const double a = *(const double *)left, b = *(const double *)right;
  return (a > b) - (a < b);
}
int main(int argc, char **argv) {
  if (argc != 3) return 2;
  sqlite3 *db = NULL;
  check(exsqlite3_open_v2(argv[1], &db, SQLITE_OPEN_READONLY, NULL) == SQLITE_OK, db);
  exsqlite3_stmt *stmt;
  char *plan = exsqlite3_mprintf("EXPLAIN QUERY PLAN %s", argv[2]);
  check(exsqlite3_prepare_v2(db, plan, -1, &stmt, NULL) == SQLITE_OK, db);
  exsqlite3_free(plan);
  int rc;
  while ((rc = exsqlite3_step(stmt)) == SQLITE_ROW) puts((const char *)exsqlite3_column_text(stmt, 3));
  check(rc == SQLITE_DONE, db);
  exsqlite3_finalize(stmt);
  double elapsed[120];
  int vm = 0;
  for (int i = -12; i < 120; i++) {
    double start = clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6;
    check(exsqlite3_prepare_v2(db, argv[2], -1, &stmt, NULL) == SQLITE_OK, db);
    while ((rc = exsqlite3_step(stmt)) == SQLITE_ROW) {}
    check(rc == SQLITE_DONE, db);
    if (i >= 0) elapsed[i] = clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6 - start;
    if (i == 119) {
      for (int loop = 0;; loop++) {
        sqlite3_int64 visits, executions;
        const char *name;
        if (exsqlite3_stmt_scanstatus(stmt, loop, SQLITE_SCANSTAT_NAME, &name)) break;
        exsqlite3_stmt_scanstatus(stmt, loop, SQLITE_SCANSTAT_NVISIT, &visits);
        exsqlite3_stmt_scanstatus(stmt, loop, SQLITE_SCANSTAT_NLOOP, &executions);
        printf("%s visits=%lld loops=%lld\n", name, visits, executions);
      }
      vm = exsqlite3_stmt_status(stmt, SQLITE_STMTSTATUS_VM_STEP, 0);
    }
    exsqlite3_finalize(stmt);
  }
  qsort(elapsed, 120, sizeof(double), compare);
  printf("SQLite %s P50=%.6fms P95=%.6fms VM=%d\n", exsqlite3_libversion(), elapsed[59], elapsed[113], vm);
  return exsqlite3_close(db) != SQLITE_OK;
}
