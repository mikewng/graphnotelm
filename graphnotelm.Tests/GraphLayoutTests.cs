using graphnotelm.Core.Models;
using graphnotelm.Core.Models.DTOs;
using graphnotelm.Core.Services;
using graphnotelm.Core.Services.Contracts;
using graphnotelm.Infrastructure.Repository;
using graphnotelm.Infrastructure.Repository.Contracts;
using graphnotelm.Utils;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Moq;

namespace graphnotelm.Tests
{
    /// <summary>Saved graph positions, against a real SQLite file in a per-test temp directory.</summary>
    public class GraphLayoutRepositoryTests : IDisposable
    {
        private readonly string _tempDir = Path.Combine(Path.GetTempPath(), "graphnotelm-tests", Guid.NewGuid().ToString());
        private readonly IConfiguration _configuration;
        private readonly Guid _graphId = Guid.NewGuid();

        public GraphLayoutRepositoryTests()
        {
            Directory.CreateDirectory(_tempDir);
            _configuration = new ConfigurationBuilder()
                .AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:LocalDB"] = $"Data Source={Path.Combine(_tempDir, "graphnotelm.db")}",
                })
                .Build();
        }

        public void Dispose()
        {
            // Pooled connections keep the database file locked on Windows.
            SqliteConnection.ClearAllPools();
            try { Directory.Delete(_tempDir, recursive: true); }
            catch (IOException) { }
        }

        private static NodePosition At(Guid nodeId, double x, double y) => new() { NodeId = nodeId, X = x, Y = y };

        [Fact]
        public async Task SaveMany_StoresEachLayoutSeparately_AndUpdatesInPlace()
        {
            var repo = new SQLiteGraphLayoutRepository(_configuration);
            var a = Guid.NewGuid();
            var b = Guid.NewGuid();

            await repo.SaveManyAsync(_graphId, GraphLayoutNames.Natural, new[] { At(a, 1, 2), At(b, 3, 4) });
            await repo.SaveManyAsync(_graphId, GraphLayoutNames.Compact, new[] { At(a, 10, 20) });
            await repo.SaveManyAsync(_graphId, GraphLayoutNames.Natural, new[] { At(a, 5.5, -6.25) });

            var layouts = await repo.GetByGraphAsync(_graphId);

            var natural = layouts[GraphLayoutNames.Natural].ToDictionary(p => p.NodeId);
            Assert.Equal((5.5, -6.25), (natural[a].X, natural[a].Y));
            Assert.Equal((3.0, 4.0), (natural[b].X, natural[b].Y));
            var compact = Assert.Single(layouts[GraphLayoutNames.Compact]);
            Assert.Equal((10.0, 20.0), (compact.X, compact.Y));
        }

        [Fact]
        public async Task Deletes_AreScopedToTheirLayoutNodeAndGraph()
        {
            var repo = new SQLiteGraphLayoutRepository(_configuration);
            var otherGraph = Guid.NewGuid();
            var a = Guid.NewGuid();
            var b = Guid.NewGuid();
            await repo.SaveManyAsync(_graphId, GraphLayoutNames.Natural, new[] { At(a, 1, 1), At(b, 2, 2) });
            await repo.SaveManyAsync(_graphId, GraphLayoutNames.Compact, new[] { At(a, 1, 1) });
            await repo.SaveManyAsync(otherGraph, GraphLayoutNames.Natural, new[] { At(a, 9, 9) });

            await repo.DeleteByNodeAsync(_graphId, a);
            var afterNode = await repo.GetByGraphAsync(_graphId);
            Assert.Equal(b, Assert.Single(afterNode[GraphLayoutNames.Natural]).NodeId);
            Assert.False(afterNode.ContainsKey(GraphLayoutNames.Compact));

            await repo.DeleteLayoutAsync(_graphId, GraphLayoutNames.Natural);
            Assert.Empty(await repo.GetByGraphAsync(_graphId));

            await repo.SaveManyAsync(_graphId, GraphLayoutNames.Natural, new[] { At(b, 2, 2) });
            await repo.DeleteByGraphAsync(_graphId);
            Assert.Empty(await repo.GetByGraphAsync(_graphId));
            Assert.Single((await repo.GetByGraphAsync(otherGraph))[GraphLayoutNames.Natural]);
        }

        [Fact]
        public async Task Table_SurvivesReopeningTheDatabase()
        {
            var node = Guid.NewGuid();
            await new SQLiteGraphLayoutRepository(_configuration)
                .SaveManyAsync(_graphId, GraphLayoutNames.Natural, new[] { At(node, 7, 8) });

            var reopened = new SQLiteGraphLayoutRepository(_configuration);

            Assert.Single((await reopened.GetByGraphAsync(_graphId))[GraphLayoutNames.Natural]);
        }
    }

    public class GraphLayoutServiceTests
    {
        private readonly Guid _graphId = Guid.NewGuid();
        private readonly Mock<INoteGraphAccessService> _accessMock = new();
        private readonly Mock<IGraphLayoutRepository> _repoMock = new();
        private readonly GraphLayoutService _service;

        public GraphLayoutServiceTests()
        {
            _accessMock.Setup(a => a.GetAuthorizedMetadataAsync(_graphId, It.IsAny<CancellationToken>()))
                .ReturnsAsync(Result<NoteGraphMetadata>.Ok(TestData.NewMetadata(Guid.NewGuid(), _graphId)));
            _service = new GraphLayoutService(_accessMock.Object, _repoMock.Object);
        }

        private static SaveGraphLayoutRequest Request(string layout, params NodePosition[] positions)
            => new() { Layout = layout, Positions = positions.ToList() };

        [Fact]
        public async Task Save_UnknownLayout_Fails()
        {
            var result = await _service.SaveLayout(Request("sideways"), _graphId, CancellationToken.None);

            Assert.False(result.Success);
            _repoMock.Verify(r => r.SaveManyAsync(It.IsAny<Guid>(), It.IsAny<string>(), It.IsAny<IEnumerable<NodePosition>>(), It.IsAny<CancellationToken>()), Times.Never);
        }

        [Theory]
        [InlineData(double.NaN)]
        [InlineData(double.PositiveInfinity)]
        [InlineData(5_000_000)]
        public async Task Save_UnusableCoordinate_Fails(double x)
        {
            var result = await _service.SaveLayout(
                Request(GraphLayoutNames.Natural, new NodePosition { NodeId = Guid.NewGuid(), X = x, Y = 0 }),
                _graphId, CancellationToken.None);

            Assert.False(result.Success);
            Assert.Equal("Positions must be finite numbers.", result.Error);
        }

        [Fact]
        public async Task Save_AccessDenied_Fails()
        {
            var otherGraph = Guid.NewGuid();
            _accessMock.Setup(a => a.GetAuthorizedMetadataAsync(otherGraph, It.IsAny<CancellationToken>()))
                .ReturnsAsync(Result<NoteGraphMetadata>.Fail("denied"));

            var result = await _service.SaveLayout(Request(GraphLayoutNames.Natural), otherGraph, CancellationToken.None);

            Assert.Equal("denied", result.Error);
        }

        [Fact]
        public async Task Save_KeepsTheLastPositionOfARepeatedNote()
        {
            var node = Guid.NewGuid();
            List<NodePosition>? saved = null;
            _repoMock.Setup(r => r.SaveManyAsync(_graphId, GraphLayoutNames.Compact, It.IsAny<IEnumerable<NodePosition>>(), It.IsAny<CancellationToken>()))
                .Callback<Guid, string, IEnumerable<NodePosition>, CancellationToken>((_, _, p, _) => saved = p.ToList());

            var result = await _service.SaveLayout(Request(GraphLayoutNames.Compact,
                new NodePosition { NodeId = node, X = 1, Y = 1 },
                new NodePosition { NodeId = node, X = 2, Y = 3 }), _graphId, CancellationToken.None);

            Assert.True(result.Success);
            Assert.Equal(1, result.Value!.Saved);
            var position = Assert.Single(saved!);
            Assert.Equal((2.0, 3.0), (position.X, position.Y));
        }

        [Fact]
        public async Task Reset_DeletesOnlyThatLayout()
        {
            var result = await _service.ResetLayout(_graphId, GraphLayoutNames.Natural, CancellationToken.None);

            Assert.True(result.Success);
            _repoMock.Verify(r => r.DeleteLayoutAsync(_graphId, GraphLayoutNames.Natural, It.IsAny<CancellationToken>()), Times.Once);
        }
    }
}
