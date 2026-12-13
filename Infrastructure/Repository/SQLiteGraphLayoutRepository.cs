using graphnotelm.Core.Models;
using graphnotelm.Infrastructure.Repository.Contracts;
using Microsoft.Data.Sqlite;

namespace graphnotelm.Infrastructure.Repository
{
    public class SQLiteGraphLayoutRepository : IGraphLayoutRepository
    {
        private readonly string _connectionString;

        public SQLiteGraphLayoutRepository(IConfiguration configuration)
        {
            var raw = configuration.GetConnectionString("LocalDB")
                ?? throw new InvalidOperationException("LocalDB connection string missing");
            _connectionString = Environment.ExpandEnvironmentVariables(raw);
            EnsureTable();
        }

        // Local mode initializes the EF schema with EnsureCreated, which is a no-op on an
        // existing database file — so this table must create itself, like Flashcards does.
        private void EnsureTable()
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                CREATE TABLE IF NOT EXISTS GraphLayouts (
                    GraphId TEXT NOT NULL,
                    Layout  TEXT NOT NULL,
                    NodeId  TEXT NOT NULL,
                    X       REAL NOT NULL,
                    Y       REAL NOT NULL,
                    PRIMARY KEY (GraphId, Layout, NodeId)
                );
                CREATE INDEX IF NOT EXISTS IX_GraphLayouts_GraphId_NodeId ON GraphLayouts (GraphId, NodeId);
                """;
            cmd.ExecuteNonQuery();
        }

        private async Task<SqliteConnection> OpenConnectionAsync(CancellationToken ct = default)
        {
            var conn = new SqliteConnection(_connectionString);
            await conn.OpenAsync(ct);
            await using var pragma = conn.CreateCommand();
            pragma.CommandText = "PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";
            await pragma.ExecuteNonQueryAsync(ct);
            return conn;
        }

        public async Task<Dictionary<string, List<NodePosition>>> GetByGraphAsync(Guid noteGraphId, CancellationToken ct = default)
        {
            await using var conn = await OpenConnectionAsync(ct);
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT Layout, NodeId, X, Y FROM GraphLayouts WHERE GraphId = $graphId";
            cmd.Parameters.AddWithValue("$graphId", noteGraphId.ToString());

            var layouts = new Dictionary<string, List<NodePosition>>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var layout = reader.GetString(0);
                if (!layouts.TryGetValue(layout, out var positions))
                    layouts[layout] = positions = new List<NodePosition>();
                positions.Add(new NodePosition
                {
                    NodeId = Guid.Parse(reader.GetString(1)),
                    X = reader.GetDouble(2),
                    Y = reader.GetDouble(3),
                });
            }
            return layouts;
        }

        public async Task SaveManyAsync(Guid noteGraphId, string layout, IEnumerable<NodePosition> positions, CancellationToken ct = default)
        {
            await using var conn = await OpenConnectionAsync(ct);
            await using var tx = (SqliteTransaction)await conn.BeginTransactionAsync(ct);
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT INTO GraphLayouts (GraphId, Layout, NodeId, X, Y)
                VALUES ($graphId, $layout, $nodeId, $x, $y)
                ON CONFLICT(GraphId, Layout, NodeId) DO UPDATE SET X = excluded.X, Y = excluded.Y;
                """;
            cmd.Parameters.AddWithValue("$graphId", noteGraphId.ToString());
            cmd.Parameters.AddWithValue("$layout", layout);
            var nodeId = cmd.Parameters.Add("$nodeId", SqliteType.Text);
            var x = cmd.Parameters.Add("$x", SqliteType.Real);
            var y = cmd.Parameters.Add("$y", SqliteType.Real);

            foreach (var position in positions)
            {
                nodeId.Value = position.NodeId.ToString();
                x.Value = position.X;
                y.Value = position.Y;
                await cmd.ExecuteNonQueryAsync(ct);
            }
            await tx.CommitAsync(ct);
        }

        private async Task DeleteAsync(string where, Action<SqliteCommand> bind, CancellationToken ct)
        {
            await using var conn = await OpenConnectionAsync(ct);
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = $"DELETE FROM GraphLayouts WHERE {where}";
            bind(cmd);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        public Task DeleteLayoutAsync(Guid noteGraphId, string layout, CancellationToken ct = default)
            => DeleteAsync("GraphId = $graphId AND Layout = $layout", cmd =>
            {
                cmd.Parameters.AddWithValue("$graphId", noteGraphId.ToString());
                cmd.Parameters.AddWithValue("$layout", layout);
            }, ct);

        public Task DeleteByNodeAsync(Guid noteGraphId, Guid noteNodeId, CancellationToken ct = default)
            => DeleteAsync("GraphId = $graphId AND NodeId = $nodeId", cmd =>
            {
                cmd.Parameters.AddWithValue("$graphId", noteGraphId.ToString());
                cmd.Parameters.AddWithValue("$nodeId", noteNodeId.ToString());
            }, ct);

        public Task DeleteByGraphAsync(Guid noteGraphId, CancellationToken ct = default)
            => DeleteAsync("GraphId = $graphId", cmd => cmd.Parameters.AddWithValue("$graphId", noteGraphId.ToString()), ct);
    }
}
