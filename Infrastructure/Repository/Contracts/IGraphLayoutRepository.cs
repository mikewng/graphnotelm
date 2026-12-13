using graphnotelm.Core.Models;

namespace graphnotelm.Infrastructure.Repository.Contracts
{
    public interface IGraphLayoutRepository
    {
        // Every saved position in the graph, by layout name.
        public Task<Dictionary<string, List<NodePosition>>> GetByGraphAsync(Guid noteGraphId, CancellationToken ct = default);

        // Inserts or moves each node in one transaction; nodes not listed keep their positions.
        public Task SaveManyAsync(Guid noteGraphId, string layout, IEnumerable<NodePosition> positions, CancellationToken ct = default);

        public Task DeleteLayoutAsync(Guid noteGraphId, string layout, CancellationToken ct = default);
        public Task DeleteByNodeAsync(Guid noteGraphId, Guid noteNodeId, CancellationToken ct = default);
        public Task DeleteByGraphAsync(Guid noteGraphId, CancellationToken ct = default);
    }
}
