using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Aulisima.Infrastructure.Persistencia.Migraciones
{
    /// <inheritdoc />
    public partial class AgregarParticipacionesNegativas : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "negativa",
                table: "participacion",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "nota_id",
                table: "participacion",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_participacion_nota_id",
                table: "participacion",
                column: "nota_id");

            migrationBuilder.AddForeignKey(
                name: "fk_participacion_nota_nota_id",
                table: "participacion",
                column: "nota_id",
                principalTable: "nota",
                principalColumn: "id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_participacion_nota_nota_id",
                table: "participacion");

            migrationBuilder.DropIndex(
                name: "ix_participacion_nota_id",
                table: "participacion");

            migrationBuilder.DropColumn(
                name: "negativa",
                table: "participacion");

            migrationBuilder.DropColumn(
                name: "nota_id",
                table: "participacion");
        }
    }
}
