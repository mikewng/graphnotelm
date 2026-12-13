using graphnotelm.Core.Models;

namespace graphnotelm.Core.Utils
{
    // Which way to follow a relationship edge, relative to how it is stored (source → target).
    public enum EdgeDirection
    {
        Both,
        Outgoing,
        Incoming,
    }

    public class GraphView
    {
        private readonly NoteGraphDocument _document;
        private readonly Dictionary<Guid, List<NodeRelationship>> _adjacency;
        private readonly Dictionary<Guid, List<NodeRelationship>> _reverseAdjacency;
        private readonly Dictionary<Guid, NoteNode> _nodes;
        private readonly HashSet<Guid> _bidirectionalIds;
        private readonly DateTime _asOf;

        // Confidence fades with time, so a view reads it as of one moment — now by default.
        public GraphView(NoteGraphDocument graph, DateTime? asOf = null)
        {
            _document = graph;
            _asOf = asOf ?? DateTime.UtcNow;
            _nodes = graph.Nodes;
            _adjacency = new();
            _reverseAdjacency = new();
            _bidirectionalIds = graph.Relationships
                .Where(r => r.Value.IsBidirectional)
                .Select(r => r.Key)
                .ToHashSet();

            foreach (var (nodeId, node) in graph.Nodes)
            {
                _adjacency[nodeId] = node.Relationships
                    .Select(r => new NodeRelationship() { TargetNodeId=r.TargetNodeId, RelationshipId=r.RelationshipId})
                    .ToList();

                foreach (var rel in node.Relationships)
                {
                    if (!_reverseAdjacency.ContainsKey(rel.TargetNodeId))
                        _reverseAdjacency[rel.TargetNodeId] = new();

                    _reverseAdjacency[rel.TargetNodeId].Add(new NodeRelationship() { TargetNodeId = nodeId, RelationshipId = rel.RelationshipId });
                }
            }
        }

        // Core accessors the algorithms use
        public NoteNode GetNode(Guid id) => _document.Nodes[id];
        public bool HasNode(Guid id) => _document.Nodes.ContainsKey(id);
        public IReadOnlyDictionary<Guid, NoteNode> AllNodes => _document.Nodes;
        // Measured from reviews when the node has any, its self-rating otherwise.
        public float GetConfidence(Guid id) => MemoryModel.Confidence(_document.Nodes[id].Metadata, _asOf);

        public List<NodeRelationship> GetOutgoing(Guid nodeId)
            => _adjacency.GetValueOrDefault(nodeId, new());

        public List<NodeRelationship> GetIncoming(Guid nodeId)
            => _reverseAdjacency.GetValueOrDefault(nodeId, new());

        public List<Guid> GetNeighbors(Guid nodeId)
            => GetNeighbors(nodeId, EdgeDirection.Both);

        // Whether edges of this relationship type read the same both ways.
        public bool IsBidirectional(Guid relationshipId) => _bidirectionalIds.Contains(relationshipId);

        // Neighbors across edges of the given relationship types (null = every type),
        // following edges forward, backward, or both ways. Two-way edges have no direction, so
        // they're followed both ways whatever the direction asked for; with includeBidirectional
        // false they're skipped instead, for analyses that need an order (prerequisites).
        public List<Guid> GetNeighbors(
            Guid nodeId,
            EdgeDirection direction,
            IReadOnlySet<Guid>? relationshipIds = null,
            bool includeBidirectional = true)
        {
            IEnumerable<NodeRelationship> edges = direction switch
            {
                EdgeDirection.Outgoing => GetOutgoing(nodeId)
                    .Concat(GetIncoming(nodeId).Where(e => IsBidirectional(e.RelationshipId))),
                EdgeDirection.Incoming => GetIncoming(nodeId)
                    .Concat(GetOutgoing(nodeId).Where(e => IsBidirectional(e.RelationshipId))),
                _ => GetOutgoing(nodeId).Concat(GetIncoming(nodeId)),
            };

            return edges
                .Where(e => includeBidirectional || !IsBidirectional(e.RelationshipId))
                .Where(e => relationshipIds is null || relationshipIds.Contains(e.RelationshipId))
                .Select(e => e.TargetNodeId)
                .Where(HasNode) // skip edges still pointing at a deleted node
                .Distinct()
                .ToList();
        }

        // Finds nodes with no incoming edges — root concepts. Two-way edges give no
        // hierarchy, so they don't count.
        public List<Guid> GetRootNodes()
            => _document.Nodes.Keys
                .Where(id => !GetIncoming(id).Any(e => !IsBidirectional(e.RelationshipId)))
                .ToList();

        // Finds nodes with no outgoing edges — leaf concepts. Two-way edges don't count.
        public List<Guid> GetLeafNodes()
            => _document.Nodes.Keys
                .Where(id => !GetOutgoing(id).Any(e => !IsBidirectional(e.RelationshipId)))
                .ToList();
    }
}
