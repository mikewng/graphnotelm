using System.ComponentModel.DataAnnotations;
using graphnotelm.Core.Models;
using graphnotelm.Core.Utils;

namespace graphnotelm.Core.Models.DTOs
{
    public class CreateGraphRequest
    {
        [Required]
        public string Name { get; set; }
        public string Description { get; set; } = string.Empty;
        public bool isPublic { get; set; } = false;
        public bool isDeleted { get; set; } = false;
    }

    public class CreateGraphFromTextRequest
    {
        public string? Name { get; set; }
        [Required]
        public string Content { get; set; } = string.Empty;
    }

    public class EditGraphMetadataRequest
    {
        public string Name { get; set; }
        public string Description { get; set; }
    }

    public class EditGraphContextRequest
    {
        public string SystemPrompt { get; set; } = string.Empty;
    }

    public class CreateNodeRequest
    {
        public string Title { get; set; } = string.Empty;
        public string Note { get; set; } = string.Empty;
        public NoteNodeMetadata Metadata { get; set; } = new();
        public List<NodeRelationship> Relationships { get; set; } = new();
        public List<Guid> Tags { get; set; } = new();
    }

    public class CreateNotePastedRequest
    {
        public string PastedContent { get; set; } = string.Empty;
    }

    // Built by the controller from the multipart upload. The client's content type is
    // deliberately absent — the format is detected from the bytes.
    public class UploadImageRequest
    {
        public Stream Content { get; set; } = Stream.Null;
        public string FileName { get; set; } = string.Empty;
    }

    public class EditNodeRequest
    {
        public string Title { get; set; } = string.Empty;
        public string Note { get; set; } = string.Empty;
        public List<NodeRelationship> Relationships { get; set; } = new();
        public List<Guid> Tags { get; set; } = new();
    }

    public class CreateTagRequest
    {
        public string TagName { get; set; }
        public string TagColor { get; set; }
    }

    public class EditTagRequest
    {
        public Guid Id { get; set; }
        public string TagName { get; set; }
        public string TagColor { get; set; }
    }

    public class CreateFolderRequest
    {
        public string FolderName { get; set; }
        public string FolderColor { get; set; }
    }

    public class EditFolderRequest
    {
        public Guid Id { get; set; }
        public string FolderName { get; set; }
        public string FolderColor { get; set; }
    }

    // The graph's folders in their new sidebar order, first to last. Must list every
    // folder exactly once, so a client working from a stale list can't drop or duplicate one.
    public class ReorderFoldersRequest
    {
        public List<Guid> FolderIds { get; set; } = new();
    }

    // Assigns a single node to a folder. A null FolderId removes it from any folder.
    public class MoveNodeToFolderRequest
    {
        public Guid? FolderId { get; set; }
    }

    // Bulk move: places every listed node into FolderId (null = unfile them all).
    public class MoveNodesToFolderRequest
    {
        [Required]
        public List<Guid> NodeIds { get; set; } = new();
        public Guid? FolderId { get; set; }
    }

    public class CreateRelationshipRequest
    {
        public string Type { get; set; }
        public string Color { get; set; }
        public string Inverse { get; set; }
        public bool IsBidirectional { get; set; }
    }

    public class EditRelationshipRequest
    {
        public Guid Id { get; set; }
        public string Type { get; set; }
        public string Color { get; set; }
        public string Inverse { get; set; }
        // Null leaves it as it is, so clients that don't know about two-way types can't reset it.
        public bool? IsBidirectional { get; set; }
    }
    public class SaveNodeContentRequest {
        public string? Title { get; set; }
        public string? Note { get; set; }
    }

    public class EditNodeMetadataRequest
    {
        public float? UserConfidenceRate { get; set; }
        public string? LLMMetadata { get; set; }
    }

    public class AddNodeTagRequest
    {
        [Required]
        public Guid TagId { get; set; }
    }

    public class AddTagToNodesRequest
    {
        [Required]
        public List<Guid> TagIds { get; set; } = new();
        [Required]
        public List<Guid> NodeIds { get; set; } = new();
    }

    public class RemoveTagFromNodesRequest
    {
        [Required]
        public List<Guid> TagIds { get; set; } = new();
        [Required]
        public List<Guid> NodeIds { get; set; } = new();
    }

    public class SaveGraphLayoutRequest
    {
        // "natural" or "compact": the graph view keeps one arrangement for each spacing.
        [Required]
        public string Layout { get; set; } = string.Empty;
        public List<NodePosition> Positions { get; set; } = new();
    }

    public class AddNodeRelationshipRequest
    {
        [Required]
        public Guid TargetNodeId { get; set; }
        [Required]
        public Guid RelationshipId { get; set; }
    }

    public class GetNodeBatchRequest
    {
        [Required]
        public List<Guid> NodeIds { get; set; } = new();
    }

    public class SetPinnedRequest
    {
        [Required]
        public bool IsPinned { get; set; }
    }

    public class SetPinnedManyRequest
    {
        [Required]
        public List<Guid> NodeIds { get; set; } = new();
    }

    // Analysis requests bind from the query string. An empty RelationshipIds follows every relationship type.
    public class WeakestPathRequest
    {
        [Required]
        public Guid StartNodeId { get; set; }
        [Required]
        public Guid TargetNodeId { get; set; }
        public EdgeDirection Direction { get; set; } = EdgeDirection.Both;
        public List<Guid> RelationshipIds { get; set; } = new();
    }

    public class KnowledgeFrontierRequest
    {
        [Required]
        public Guid StartNodeId { get; set; }
        public float MinConfidence { get; set; } = 3.0f;
        public EdgeDirection Direction { get; set; } = EdgeDirection.Both;
        public List<Guid> RelationshipIds { get; set; } = new();
    }

    public class LearningOrderRequest
    {
        [Required]
        public Guid TargetNodeId { get; set; }
        // Outgoing when edges point from a prerequisite to the node that needs it; Incoming for the reverse.
        public EdgeDirection Direction { get; set; } = EdgeDirection.Outgoing;
        public List<Guid> RelationshipIds { get; set; } = new();
    }

    public class ReadyToLearnRequest
    {
        public float MinConfidence { get; set; } = 3.0f;
        // Outgoing when edges point from a prerequisite to the node that needs it; Incoming for the reverse.
        public EdgeDirection Direction { get; set; } = EdgeDirection.Outgoing;
        public List<Guid> RelationshipIds { get; set; } = new();
    }

    public class BottlenecksRequest
    {
        public int Limit { get; set; } = AnalysisLimits.DefaultBottlenecks;
        // Outgoing when edges point from a prerequisite to the node that needs it; Incoming for the reverse.
        public EdgeDirection Direction { get; set; } = EdgeDirection.Outgoing;
        public List<Guid> RelationshipIds { get; set; } = new();
    }

    public static class AnalysisLimits
    {
        public const int DefaultBottlenecks = 10;
        public const int MaxBottlenecks = 100;
    }

    public class CreateFlashcardRequest
    {
        [Required, MaxLength(FlashcardLimits.MaxSideLength)]
        public string Front { get; set; } = string.Empty;
        [Required, MaxLength(FlashcardLimits.MaxSideLength)]
        public string Back { get; set; } = string.Empty;
    }

    public class EditFlashcardRequest
    {
        [Required, MaxLength(FlashcardLimits.MaxSideLength)]
        public string Front { get; set; } = string.Empty;
        [Required, MaxLength(FlashcardLimits.MaxSideLength)]
        public string Back { get; set; } = string.Empty;
    }

    public static class FlashcardLimits
    {
        public const int MaxSideLength = 4000;
        public const int DefaultNewPerSession = 10;
        public const int MaxNewPerSession = 100;
    }

    // Binds from the query string.
    public class ReviewQueueRequest
    {
        public int NewLimit { get; set; } = FlashcardLimits.DefaultNewPerSession;
    }

    public class SubmitReviewRequest
    {
        [Required]
        public ReviewGrade Grade { get; set; }
        // The card that was shown, if any — recorded in the review log.
        public Guid? CardId { get; set; }
    }
}
