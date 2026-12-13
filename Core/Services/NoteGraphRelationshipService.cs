using graphnotelm.Infrastructure.Contracts;
using graphnotelm.Core.Models;
using graphnotelm.Core.Models.DTOs;
using graphnotelm.Core.Models.Mappers;
using graphnotelm.Core.Services.Contracts;
using graphnotelm.Infrastructure.Repository.Contracts;
using graphnotelm.Utils;

namespace graphnotelm.Core.Services
{
    public class NoteGraphRelationshipService : INoteGraphRelationshipService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly INoteGraphAccessService _noteGraphAccessService;
        private readonly INoteGraphRepository _noteGraphRepository;
        private readonly INoteNodeRepository _noteNodeRepository;

        public NoteGraphRelationshipService(IUnitOfWork unitOfWork, INoteGraphAccessService noteGraphAccessService, INoteGraphRepository noteGraphRepository, INoteNodeRepository noteNodeRepository)
        {
            _unitOfWork = unitOfWork;
            _noteGraphAccessService = noteGraphAccessService;
            _noteGraphRepository = noteGraphRepository;
            _noteNodeRepository = noteNodeRepository;
        }

        public async Task<Result<GetRelationshipListResponse>> GetRelationshipListByGraphId(Guid noteGraphId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<GetRelationshipListResponse>.Fail(graphDataResult.Error!);

            return Result<GetRelationshipListResponse>.Ok(new GetRelationshipListResponse
            {
                Relationships = graphDataResult.Value!.Relationships.Values.Select(r => r.Name).ToList()
            });
        }

        public async Task<Result<CreateRelationshipResponse>> CreateRelationshipByGraphId(CreateRelationshipRequest createRelationshipRequest, Guid noteGraphId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<CreateRelationshipResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            var relId = Guid.NewGuid();
            graphData.Relationships[relId] = createRelationshipRequest.ToRelationshipDefinition();

            try
            {
                await _noteGraphRepository.SaveAsync(graphData);
                return Result<CreateRelationshipResponse>.Ok(new CreateRelationshipResponse());
            }
            catch
            {
                return Result<CreateRelationshipResponse>.Fail("Failed to create relationship.");
            }
        }

        public async Task<Result<EditRelationshipResponse>> EditRelationshipByIds(EditRelationshipRequest editRelationshipRequest, Guid noteGraphId, Guid relationId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<EditRelationshipResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            if (!graphData.Relationships.TryGetValue(relationId, out var relationship))
                return Result<EditRelationshipResponse>.Fail("Relationship not found.");

            editRelationshipRequest.ApplyTo(relationship);

            // Turning a type two-way makes "A → B" and "B → A" the same link, so keep one of each pair.
            var affectedNodes = new List<NoteNode>();
            if (editRelationshipRequest.IsBidirectional is bool isBidirectional)
            {
                if (isBidirectional && !relationship.IsBidirectional)
                    affectedNodes = MergeReciprocalLinks(await _noteNodeRepository.GetNodesReferencingIdAsync(noteGraphId, relationId, ct), relationId);
                relationship.IsBidirectional = isBidirectional;
            }

            try
            {
                await _noteGraphRepository.SaveAsync(graphData);
                if (affectedNodes.Count > 0)
                    await _noteNodeRepository.SaveManyAsync(noteGraphId, affectedNodes);
                return Result<EditRelationshipResponse>.Ok(new EditRelationshipResponse());
            }
            catch
            {
                return Result<EditRelationshipResponse>.Fail("Failed to update relationship.");
            }
        }

        public async Task<Result<DeleteRelationshipResponse>> DeleteRelationshipByIds(Guid noteGraphId, Guid relationId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<DeleteRelationshipResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            if (!graphData.Relationships.Remove(relationId))
                return Result<DeleteRelationshipResponse>.Fail("Relationship not found.");

            // Only nodes using this relationship type need rewriting.
            var affectedNodes = new List<NoteNode>();
            foreach (var node in await _noteNodeRepository.GetNodesReferencingIdAsync(noteGraphId, relationId, ct))
            {
                if (node.Relationships.RemoveAll(r => r.RelationshipId == relationId) > 0)
                    affectedNodes.Add(node);
            }

            try
            {
                await _noteGraphRepository.SaveAsync(graphData);
                if (affectedNodes.Count > 0)
                    await _noteNodeRepository.SaveManyAsync(noteGraphId, affectedNodes);
                return Result<DeleteRelationshipResponse>.Ok(new DeleteRelationshipResponse());
            }
            catch
            {
                return Result<DeleteRelationshipResponse>.Fail("Failed to delete relationship.");
            }
        }

        public async Task<Result<AddNodeRelationshipResponse>> AddRelationshipToNode(AddNodeRelationshipRequest request, Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            // Relationship definitions live on the document; only the source node is
            // loaded and the target is checked for existence.
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<AddNodeRelationshipResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            var node = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (node is null)
                return Result<AddNodeRelationshipResponse>.Fail("Node not found in graph.");
            if (request.TargetNodeId == noteNodeId)
                return Result<AddNodeRelationshipResponse>.Fail("A node cannot have a relationship with itself.");
            if (!await _noteNodeRepository.ExistsAsync(noteGraphId, request.TargetNodeId, ct))
                return Result<AddNodeRelationshipResponse>.Fail("Target node not found in graph.");
            if (!graphData.Relationships.ContainsKey(request.RelationshipId))
                return Result<AddNodeRelationshipResponse>.Fail("Relationship type not found in graph.");
            if (node.Relationships.Any(r => r.TargetNodeId == request.TargetNodeId && r.RelationshipId == request.RelationshipId))
                return Result<AddNodeRelationshipResponse>.Fail("This relationship already exists on the node.");
            if (graphData.Relationships[request.RelationshipId].IsBidirectional)
            {
                // A two-way link from the other note already says the same thing.
                var target = await _noteNodeRepository.GetByIdAsync(noteGraphId, request.TargetNodeId, ct);
                if (target is not null && target.Relationships.Any(r => r.TargetNodeId == noteNodeId && r.RelationshipId == request.RelationshipId))
                    return Result<AddNodeRelationshipResponse>.Fail("These notes are already linked this way.");
            }

            node.Relationships.Add(new NodeRelationship { TargetNodeId = request.TargetNodeId, RelationshipId = request.RelationshipId });

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, node);
                return Result<AddNodeRelationshipResponse>.Ok(new AddNodeRelationshipResponse { NodeId = noteNodeId, Relationships = node.Relationships });
            }
            catch
            {
                return Result<AddNodeRelationshipResponse>.Fail("Failed to add relationship to node.");
            }
        }

        // For each pair of notes linked both ways by this type, drops the link on the note whose id
        // sorts last (so the result doesn't depend on load order). Returns the notes that changed.
        public static List<NoteNode> MergeReciprocalLinks(IEnumerable<NoteNode> nodes, Guid relationId)
        {
            var nodeList = nodes.ToList();
            var links = nodeList
                .SelectMany(n => n.Relationships
                    .Where(r => r.RelationshipId == relationId)
                    .Select(r => (Source: n.Id, Target: r.TargetNodeId)))
                .ToHashSet();

            var changed = new List<NoteNode>();
            foreach (var node in nodeList)
            {
                var removed = node.Relationships.RemoveAll(r => r.RelationshipId == relationId
                    && links.Contains((r.TargetNodeId, node.Id))
                    && node.Id.CompareTo(r.TargetNodeId) > 0);
                if (removed > 0)
                    changed.Add(node);
            }
            return changed;
        }

        public async Task<Result<RemoveNodeRelationshipResponse>> RemoveRelationshipFromNode(Guid noteGraphId, Guid noteNodeId, Guid targetNodeId, Guid relationshipId, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<RemoveNodeRelationshipResponse>.Fail(metadataResult.Error!);

            var node = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (node is null)
                return Result<RemoveNodeRelationshipResponse>.Fail("Node not found in graph.");

            var removed = node.Relationships.RemoveAll(r => r.TargetNodeId == targetNodeId && r.RelationshipId == relationshipId);
            if (removed == 0)
                return Result<RemoveNodeRelationshipResponse>.Fail("Relationship not found on node.");

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, node);
                return Result<RemoveNodeRelationshipResponse>.Ok(new RemoveNodeRelationshipResponse
                {
                    NodeId = noteNodeId,
                    RemovedTargetNodeId = targetNodeId,
                    RemovedRelationshipId = relationshipId
                });
            }
            catch
            {
                return Result<RemoveNodeRelationshipResponse>.Fail("Failed to remove relationship from node.");
            }
        }
    }
}
